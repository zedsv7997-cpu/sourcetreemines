// Phát hành phiên bản ghi trong tauri.conf.json: build, ký, rồi đưa bộ cài lên nhánh `releases`, nơi các bản đã cài hỏi bản mới.
// Nâng phiên bản và commit xong thì chạy `node release.mjs`. Cần khóa ở ~/.tauri/treemine.key: mất khóa này thì
// các bản đã cài không tự cập nhật được nữa.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const root = import.meta.dirname
const { version, plugins } = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'))
const feed = plugins.updater.endpoints[0]
const [, owner, repo] = feed.match(/com\/(.+?)\/(.+?)\/releases\//)
const setup = join(root, `src-tauri/target/release/bundle/nsis/TreeMine_${version}_x64-setup.exe`)
const run = (cwd, file, ...args) => execFileSync(file, args, { cwd, stdio: 'inherit' })

// File .exe giữ đường dẫn lúc build, trong đó có tên người dùng Windows: thay đi trước khi đưa ra công khai.
process.env.CARGO_ENCODED_RUSTFLAGS = `--remap-path-prefix=${homedir()}=~`
run(root, 'cargo', 'tauri', 'build', '--', '--locked')
run(root, 'cargo', 'tauri', 'signer', 'sign', '-f', join(homedir(), '.tauri/treemine.key'), '-p', '', '--app-version', version, setup)

const out = mkdtempSync(join(tmpdir(), 'treemine-'))
// Tên không kèm số phiên bản để link tải trong README luôn đúng.
copyFileSync(setup, join(out, 'TreeMine-setup.exe'))
const platform = { signature: readFileSync(`${setup}.sig`, 'utf8'), url: feed.replace('latest.json', 'TreeMine-setup.exe') }
writeFileSync(join(out, 'latest.json'), JSON.stringify({ version, platforms: { 'windows-x86_64': platform } }, null, 2))
run(out, 'git', 'init', '-q')
run(out, 'git', 'add', '.')
// Không dùng tên và email trong cấu hình Git của máy, vì ai cũng đọc được commit này.
run(out, 'git', '-c', `user.name=${owner}`, '-c', `user.email=${owner}@users.noreply.github.com`, 'commit', '-q', '-m', `TreeMine ${version}`)
// Nhánh này chỉ giữ một commit, mỗi lần thay hẳn, để bộ cài cũ không làm nặng repo.
run(out, 'git', 'push', '--force', `https://github.com/${owner}/${repo}.git`, 'HEAD:releases')
rmSync(out, { recursive: true, force: true })
