// Phát hành phiên bản ghi trong tauri.conf.json: build, ký, rồi đưa bộ cài lên repo công khai mà các bản đã cài vẫn hỏi.
// Nâng phiên bản và commit xong thì chạy `node release.mjs`. Cần khóa ở ~/.tauri/treemine.key: mất khóa này thì
// các bản đã cài không tự cập nhật được nữa.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const root = import.meta.dirname
const { version, plugins } = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'))
const feed = plugins.updater.endpoints[0]
const [, owner, repo] = feed.match(/com\/(.+?)\/(.+?)\/main\//)
const name = `TreeMine_${version}_x64-setup.exe`, setup = join(root, 'src-tauri/target/release/bundle/nsis', name)
const run = (cwd, file, ...args) => execFileSync(file, args, { cwd, stdio: 'inherit' })

// File .exe giữ đường dẫn lúc build, trong đó có tên người dùng Windows: thay đi trước khi đưa ra công khai.
process.env.CARGO_ENCODED_RUSTFLAGS = `--remap-path-prefix=${homedir()}=~`
run(root, 'cargo', 'tauri', 'build', '--', '--locked')
run(root, 'cargo', 'tauri', 'signer', 'sign', '-f', join(homedir(), '.tauri/treemine.key'), '-p', '', '--app-version', version, setup)

const out = mkdtempSync(join(tmpdir(), 'treemine-'))
run(out, 'git', 'clone', '--depth', '1', `https://github.com/${owner}/${repo}.git`, '.')
copyFileSync(setup, join(out, name))
const platform = { signature: readFileSync(`${setup}.sig`, 'utf8'), url: feed.replace('latest.json', name) }
writeFileSync(join(out, 'latest.json'), JSON.stringify({ version, platforms: { 'windows-x86_64': platform } }, null, 2))
writeFileSync(join(out, 'README.md'), `# TreeMine

A Git GUI for Windows, laid out like Sourcetree.

**[Download TreeMine ${version}](https://github.com/${owner}/${repo}/raw/main/${name})**

You need [Git for Windows](https://git-scm.com) for the app to work. The installer is not signed, so Windows may show a warning: click More info, then Run anyway. Later versions install from inside the app: click Update at the top right when it appears.
`)
run(out, 'git', 'add', '.')
// Không dùng tên và email trong cấu hình Git của máy, vì ai cũng đọc được commit ở đây.
run(out, 'git', '-c', `user.name=${owner}`, '-c', `user.email=${owner}@users.noreply.github.com`, 'commit', '-m', `TreeMine ${version}`)
run(out, 'git', 'push', 'origin', 'HEAD:main')
rmSync(out, { recursive: true, force: true })
