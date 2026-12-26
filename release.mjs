// Phát hành phiên bản ghi trong tauri.conf.json: build, ký, rồi đưa bộ cài lên nhánh `releases`, nơi các bản đã cài hỏi bản mới.
// Nâng phiên bản và commit xong thì chạy `node release.mjs`. Cần khóa ở ~/.tauri/treemine.key: mất khóa này thì
// các bản đã cài không tự cập nhật được nữa.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const cwd = import.meta.dirname
const { version, plugins } = JSON.parse(readFileSync(join(cwd, 'src-tauri/tauri.conf.json'), 'utf8'))
const feed = plugins.updater.endpoints[0]
const [, owner] = feed.match(/com\/(.+?)\//)
const name = `TreeMine_${version}_x64-setup.exe`
const setup = join(cwd, 'src-tauri/target/release/bundle/nsis', name)
const cargo = (...args) => execFileSync('cargo', args, { cwd, stdio: 'inherit' })
const git = (args, input) => execFileSync('git', args, { cwd, input, encoding: 'utf8' }).trim()
const blob = content => git(['hash-object', '-w', '--stdin'], content)

// Link tải trong README trỏ tới đúng file này, quên sửa thì người tải gặp trang lỗi.
if (!readFileSync(join(cwd, 'README.md'), 'utf8').includes(`/raw/releases/${name})`)) throw Error(`README.md chưa có link tải ${name}`)

// File .exe giữ đường dẫn lúc build, trong đó có tên người dùng Windows: thay đi trước khi đưa ra công khai.
process.env.CARGO_ENCODED_RUSTFLAGS = `--remap-path-prefix=${homedir()}=~`
cargo('tauri', 'build', '--', '--locked')
cargo('tauri', 'signer', 'sign', '-f', join(homedir(), '.tauri/treemine.key'), '-p', '', '--app-version', version, setup)

const platform = { signature: readFileSync(`${setup}.sig`, 'utf8'), url: feed.replace('latest.json', name) }
const latest = JSON.stringify({ version, platforms: { 'windows-x86_64': platform } }, null, 2)
const tree = git(['mktree'], `100644 blob ${blob(readFileSync(setup))}\t${name}\n100644 blob ${blob(latest)}\tlatest.json\n`)
// Không dùng tên và email trong cấu hình Git của máy, vì ai cũng đọc được commit này.
const commit = git(['-c', `user.name=${owner}`, '-c', `user.email=${owner}@users.noreply.github.com`, 'commit-tree', tree, '-m', `TreeMine ${version}`])
// Nhánh này chỉ giữ một commit, mỗi lần thay hẳn, để bộ cài cũ không làm nặng repo.
git(['push', '--force', 'origin', `${commit}:refs/heads/releases`])
