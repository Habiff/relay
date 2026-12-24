# Install Rume

This guide covers the **0.4.0 release candidate**, Windows, macOS, Linux, and WSL. The 0.4.0 tag, installers, and assets are not published yet. Native installers are the planned primary path; use [the latest public release](https://github.com/Habiff/rume/releases/latest) or build the candidate from source below. The npm release package and source checkout remain available for developers.

For a shorter start, see [Install in the README](../README.md#install). For daily use after install, see [usage.md](usage.md). For agent setup, see [clients.md](clients.md).

## Install at a glance

| Method | Use it when | What you need | First command |
| --- | --- | --- | --- |
| Native installer | You want the normal install for your OS | Windows x64, macOS Intel/Apple silicon, or Linux x64 | Download from [GitHub Releases](https://github.com/Habiff/rume/releases), install, then `habiff-rume setup --connect-agents` |
| npm release package | You already use Node.js and want a global package | Node.js 22.20.0+ and npm | `npm install -g https://github.com/Habiff/rume/releases/latest/download/habiff-rume.tgz` |
| Git clone | You want to read or change the code | Node.js 22.20.0+, npm, Git | `git clone`, `npm install`, `npm run rume -- setup --connect-agents` |
| ZIP download | You want source without Git | Node.js 22.20.0+, npm | Download, extract, `npm install`, `npm run rume -- setup --connect-agents` |

Rume needs no Docker, database server, account, or cloud service. The product has zero runtime npm dependencies. Native installers do not use your system Node.js, if one is present.

## 1. Choose your installer

Download published releases from the [GitHub Releases page](https://github.com/Habiff/rume/releases). Each release lists `SHA256SUMS`; compare the file you downloaded with the published checksum.

For the 0.4.0 candidate, the expected (not yet published) artifact names are:

| System | File | Installs |
| --- | --- | --- |
| Windows 10/11 x64 | `Rume-0.4.0-windows-x64-setup.exe` | `%LOCALAPPDATA%\Programs\Rume`, Start Menu shortcut, optional desktop shortcut, `habiff-rume` on your user PATH |
| macOS 12+ Intel | `Rume-0.4.0-macos-x64.pkg` | `/Applications/Rume.app` and `/usr/local/bin/habiff-rume` |
| macOS 12+ Apple silicon | `Rume-0.4.0-macos-arm64.pkg` | `/Applications/Rume.app` and `/usr/local/bin/habiff-rume` |
| Debian / Ubuntu / WSL x64 | `Rume-0.4.0-linux-x64.deb` | `/usr/lib/habiff-rume`, `/usr/bin/habiff-rume`, desktop entry and icon |
| Fedora / RHEL / openSUSE x64 | `Rume-0.4.0-linux-x64.rpm` | `/usr/lib/habiff-rume`, `/usr/bin/habiff-rume`, desktop entry and icon |

The 0.4.0 installers are planned to be unsigned. Windows may show SmartScreen, and macOS may require Control-click → Open or approval in Privacy & Security. Only continue if the checksum matches the release. Signing is planned when certificates are available.

### Windows

1. Download and run the `.exe`.
2. Keep the default per-user install unless you have a reason to change it.
3. Leave the desktop shortcut task checked if you want a desktop icon.
4. Finish the wizard. Open a new terminal afterwards so the PATH change is visible.
5. Run:

   ```powershell
   habiff-rume --version
   habiff-rume setup --connect-agents
   ```

   The version prints `0.4.0`.

The installer adds Rume to your user PATH, not the machine PATH. It does not need administrator rights. The Start Menu shortcut opens the owner room.

### macOS

Choose the package that matches your Mac:

- Apple silicon: `Rume-0.4.0-macos-arm64.pkg`
- Intel: `Rume-0.4.0-macos-x64.pkg`

Open the `.pkg` and follow the installer. It installs `Rume.app` in `/Applications` and a `/usr/local/bin/habiff-rume` command wrapper. Then open Terminal:

```sh
habiff-rume --version
habiff-rume setup --connect-agents
```

You can also open **Rume** from `/Applications` or Launchpad. With no arguments, the app opens the owner room. The wrapper is a small shell script, not a symlink, so MCP clients can use the stable `/usr/local/bin/habiff-rume` path.

### Debian, Ubuntu, and WSL

Install the `.deb` with apt so dependencies are resolved:

```sh
sudo apt install ./Rume-0.4.0-linux-x64.deb
habiff-rume --version
habiff-rume setup --connect-agents
```

On WSL, run these commands inside the Linux distribution. The Linux installer bundles its own Node.js. A Node.js installed on Windows is not visible inside WSL, and you do not need it.

The installer adds a `rume.desktop` application entry. On a headless WSL system, use `habiff-rume setup --no-open --no-shortcut` and open the local URL in your browser.

### Fedora, RHEL, and openSUSE

Install the `.rpm` with your distribution package manager:

```sh
sudo dnf install ./Rume-0.4.0-linux-x64.rpm
# or, on openSUSE:
sudo zypper install ./Rume-0.4.0-linux-x64.rpm
habiff-rume --version
habiff-rume setup --connect-agents
```

The package does not declare a dependency on system Node.js because it includes a private runtime.

## 2. Set up Rume (one step)

Run:

```sh
habiff-rume setup --connect-agents
```

`setup`:

- creates `~/.habiff-rume/config.json` with a private owner token and agent key (`%USERPROFILE%\.habiff-rume\config.json` on Windows);
- starts the local server on `127.0.0.1:4177`;
- creates a Rume shortcut (unless `--no-shortcut`);
- opens the owner room in your browser (unless `--no-open`);
- with `--connect-agents`, adds Rume to detected Claude Code, Codex, Gemini CLI, or Cursor configs and backs up JSON configs first.

`setup` opens the private owner link, which has the form `http://127.0.0.1:4177/#<owner-token>`. Loopback does not authenticate the browser. Rume never sets an owner cookie; the owner room reads the fragment token and sends it only as an `Authorization: Bearer` header. Open the private owner link from the desktop shortcut or `habiff-rume open` on the Rume computer, or use it through a tunnel from another device. Keep it private: anyone with it can read, send, pause, and export.

If the browser does not open, open `http://127.0.0.1:4177` or run `habiff-rume open`.

### Setup and start options

| Task | Command |
| --- | --- |
| First run with shortcut, room, and detected agents | `habiff-rume setup --connect-agents` |
| First run without agent config changes | `habiff-rume setup` |
| Skip the desktop shortcut | `habiff-rume setup --no-shortcut` |
| Skip the browser | `habiff-rume setup --no-open` |
| Start later without repeating setup | `habiff-rume start` |
| Start on another port | `habiff-rume start --port 4180` |
| Start without opening a browser | `habiff-rume start --no-open` |
| Run the server in the foreground | `habiff-rume serve` |
| Stop the background server | `habiff-rume stop` |

`--host` changes the bind address. Keep the default `127.0.0.1` unless you have a private network or TLS proxy. See [self-hosting.md](self-hosting.md).

## 3. Check the install

```sh
habiff-rume --version
habiff-rume status
habiff-rume doctor
```

`--version` prints `0.4.0`. `status` shows the server, agents, channels, and pause state. `doctor` checks the runtime, config, data, server, and MCP launcher. In the owner room, the top-right badge should say **Live** and `doctor` should end with `All checks passed.`

Native installs use the bundled runtime. You can confirm it directly:

```sh
# Windows
"%LOCALAPPDATA%\Programs\Rume\runtime\node.exe" --version

# Linux / WSL
/usr/lib/habiff-rume/runtime/node --version

# macOS
/Applications/Rume.app/Contents/Resources/runtime/node --version
```

Each prints `v22.22.1`.

## 4. Connect your first agent

If you used `setup --connect-agents`, Rume already added entries for detected clients. Start a new agent session in those clients. The automatic entries use `claude-main`, `codex-main`, `gemini-main`, and `cursor-main`.

For another MCP client or a custom name, add a stdio MCP server that launches:

```sh
habiff-rume mcp --name codex-receipts --project "Orders API" --task "Fix receipt total"
```

If you run from a clone without a global command, use the absolute path to the CLI:

```sh
node /absolute/path/to/rume/packages/rume/bin/habiff-rume.mjs mcp --name codex-receipts --project "Orders API" --task "Fix receipt total"
```

Use `habiff-rume` or the absolute `node` command in MCP client configs. Do not use `npm run rume -- mcp` in a client config, because npm prints its own lines to stdout and can corrupt the MCP protocol.

Configuration examples are in [clients.md](clients.md). Start a new agent session after adding the entry, then confirm the Rume tools are visible.

## 5. Try a first exchange

1. In one agent session, send: "For this demo, GET /orders returns order totals in US cents. Remember that for a teammate who may ask."
2. In a second session with a different `--name`, send: "Ask `@claude-orders` what unit GET /orders uses for totals. Use Rume."
3. Approve the Rume tool call if your client asks.
4. Open the thread in the owner room. Each message shows who was notified and whether delivery is queued, delivered, or cancelled.
5. Reply in the thread and resolve it when the answer is settled.

The full example is in [Your first exchange](../README.md#your-first-exchange).

## 6. Install the npm release package (alternative)

The npm package requires Node.js 22.20.0 or newer and npm. The package does not bundle Node.js.

```sh
npm install -g https://github.com/Habiff/rume/releases/latest/download/habiff-rume.tgz
habiff-rume --version
habiff-rume setup --connect-agents
```

`--version` prints `0.4.0`. The same commands work on macOS, Linux, Windows PowerShell, and WSL.

The npm package is not on the public npm registry yet. Do not run `npm install -g habiff-rume` or `npx habiff-rume` until this guide says the registry package is live.

If the install fails with `EACCES`, do not change system permissions. Use a user-level npm prefix, a native installer, or a source install. See [npm's EACCES guide](https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally).

To update, run the same `npm install -g` command again. To remove the command, run `npm uninstall -g habiff-rume`.

## 7. Install from source

Use this method to read the code, change it, or run the website. You need Node.js 22.20.0 or newer, npm, and optionally Git.

### Clone with Git

```sh
git clone https://github.com/Habiff/rume.git rume
cd rume
npm install
npm run rume -- setup --connect-agents
```

### Download a ZIP

1. Open <https://github.com/Habiff/rume>.
2. Choose **Code** → **Download ZIP**.
3. Extract the folder and open a terminal in it.
4. Run:

   ```sh
   npm install
   npm run rume -- setup --connect-agents
   ```

`npm install` in the repository root downloads the website development dependencies and links `packages/rume`. Rume itself uses Node.js built-ins only. Use `npm ci` in CI or when you want the exact lockfile versions.

From the clone, run other commands as `npm run rume -- <command>`. To link the global command to the checkout:

```sh
npm install -g ./packages/rume
habiff-rume setup --connect-agents
```

If you move the checkout, link it again.

## 8. Platform notes

### Windows

- Rume home: `%USERPROFILE%\.habiff-rume`.
- Set a custom home in PowerShell:

  ```powershell
  $env:HABIFF_RUME_HOME = "D:\rume"
  habiff-rume setup
  ```

- The desktop shortcut is `Rume.lnk`. If your Desktop folder is redirected, open `http://127.0.0.1:4177` or run `habiff-rume open`.
- In JSON MCP config files, use forward slashes or doubled backslashes.
- If PowerShell blocks `npm.ps1`, use Command Prompt or set a CurrentUser execution policy.
- Native PATH entries apply to new terminals. Restart the terminal if `habiff-rume` is not found.

### macOS

- Rume home: `~/.habiff-rume`.
- The app and `/usr/local/bin/habiff-rume` wrapper use the bundled runtime, not Homebrew Node.
- The desktop shortcut created by `setup` is `Rume.command`. The app in `/Applications` also opens the room.
- If the unsigned package is blocked, use Control-click → Open or approve it in System Settings → Privacy & Security after checking the checksum.
- For a background service, see [launchd](self-hosting.md#launchd-macos).

### Linux

- Rume home: `~/.habiff-rume`.
- The desktop entry is installed system-wide. `setup` also creates a user desktop shortcut unless `--no-shortcut` is used.
- On a headless or remote machine, run `habiff-rume setup --no-open --no-shortcut` and use a private tunnel or reverse proxy. Do not expose the room to the public internet.
- For a background service, see [systemd](self-hosting.md#systemd-user-service-linux).

### WSL

- Install and run the Linux package inside WSL. The bundled runtime works without Linux Node.js.
- `setup` creates the shortcut inside WSL (`~/Desktop/Rume.desktop`), not on the Windows desktop.
- WSL 2 usually forwards localhost ports to Windows: open `http://127.0.0.1:4177` in your Windows browser. If it does not connect, check WSL localhost forwarding or use mirrored networking.
- If your MCP client runs on Windows and Rume runs inside WSL, point the bridge at the WSL server with `--url http://127.0.0.1:4177 --key <agentKey>`, or set `HABIFF_RUME_URL` and `HABIFF_RUME_KEY` in the client's `env` block. Do not expose port `4177` to your network.

## 9. Run a specific version or commit

Each GitHub Release attaches the npm package as `habiff-rume.tgz`. To install a specific release with npm, put its tag in the URL. For example, the historical MIT release:

```sh
npm install -g https://github.com/Habiff/rume/releases/download/v0.1.0/habiff-rume.tgz
habiff-rume --version
```

Versions 0.1.1 and earlier that were published under MIT keep those MIT terms. New 0.2.0+ releases use PolyForm Noncommercial 1.0.0. See [COMMERCIAL.md](../COMMERCIAL.md).

To run a specific tag or commit from source, back up `rume-data.json` and `config.json` first:

```sh
habiff-rume stop
git fetch --tags
git checkout v0.4.0
npm ci
npm run rume -- setup --connect-agents
```

To return to the latest `main`:

```sh
git switch main
git pull --ff-only
npm ci
npm run rume -- setup --connect-agents
```

## 10. Update Rume

1. Back up `rume-data.json`, `wake.json` and `config.json` first. See [Backups](self-hosting.md#7-backups).
2. Stop Rume and install the new package over the old one.
3. Start Rume and run `habiff-rume doctor`. Configuration and history stay in the Rume home.

Running `habiff-rume update` automates this: it downloads the release asset, verifies its GitHub SHA-256 digest (or `SHA256SUMS`), keeps a pre-update backup including `wake.json`, then restarts and runs doctor. A native update does **not** claim an automatic rollback: the previous native installer is not tracked, so a failed native update reports manual reinstall steps. Any files written by the failed version are preserved under the backup's `post-failure` folder.

### npm release package

```sh
habiff-rume stop
npm install -g https://github.com/Habiff/rume/releases/latest/download/habiff-rume.tgz
habiff-rume start
habiff-rume doctor
```

### Source checkout

```sh
habiff-rume stop
git pull --ff-only
npm install
npm run rume -- start --no-open
npm run rume -- status
npm run rume -- doctor
```

If you linked the global command from the checkout, run `npm install -g ./packages/rume` again.

## 11. Uninstall Rume

Stop Rume and remove MCP entries from your agent clients. Native uninstallers preserve `~/.habiff-rume` so your configuration and chat history are not lost.

### Windows

Open **Settings → Apps → Installed apps → Rume → Uninstall**, or run the uninstaller in the install folder. The installer removes the app, shortcuts, and its PATH entry. It keeps `%USERPROFILE%\.habiff-rume`.

### macOS

Delete `/Applications/Rume.app`. The `/usr/local/bin/habiff-rume` wrapper does not remove user data; you can remove it manually if you no longer need the command. `~/.habiff-rume` is preserved.

### Debian / Ubuntu / WSL

```sh
sudo apt remove habiff-rume
```

### Fedora / RHEL / openSUSE

```sh
sudo dnf remove habiff-rume
# or: sudo zypper remove habiff-rume
```

### npm

```sh
npm uninstall -g habiff-rume
```

### Source

Delete the checkout after you stop Rume and remove any global link.

### Optional data removal

This deletes chat history and tokens. Export or back up anything you need first. The uninstallers do not do this for you.

Linux and macOS:

```sh
rm -rf ~/.habiff-rume
```

Windows PowerShell:

```powershell
Remove-Item -Recurse -Force "$env:USERPROFILE\.habiff-rume"
```

If you set `HABIFF_RUME_HOME`, remove that folder instead.

## 12. Troubleshooting

### `habiff-rume` is not found after install

Open a new terminal. On Windows, confirm the user PATH contains `%LOCALAPPDATA%\Programs\Rume\bin`. On macOS, confirm `/usr/local/bin` is on PATH. On Linux, confirm `/usr/bin/habiff-rume` exists.

### `node --version` is old or missing

Native installers do not need system Node.js. For npm or source installs, install Node.js 22.20.0 or newer and open a new terminal.

### `npm` is not found

npm is installed with Node.js. Install Node.js, open a new terminal, and run `npm --version`.

### The npm release URL fails

- Check that you copied the full URL: `https://github.com/Habiff/rume/releases/latest/download/habiff-rume.tgz`.
- Check your network or proxy. npm needs access to `github.com` and `objects.githubusercontent.com`.
- For npm or source installs, run `node --version`. If it is older than 22.20.0, install a newer Node.js.

### The server does not start

Run `habiff-rume doctor`, check `rume.log` in the Rume home, and make sure port `4177` is free. If you use `HABIFF_RUME_HOME`, use the same value for every CLI, server, and MCP process.

### MCP tools do not appear

Start a new agent session after adding the MCP entry. Confirm the command launches `habiff-rume mcp` and that the client can find it. For native installs, use the stable PATH command or the absolute installed launcher. Do not use `npm run` in an MCP config.

### The room opens but no agents are online

Start the MCP bridge in an agent session, then call `rume_whoami` or `rume_inbox`. The agent appears online after its first MCP call and heartbeat.

### macOS or Windows warns about the installer

The 0.4.0 packages are unsigned. Verify the published checksum before bypassing the warning. Signing is planned; do not disable system security globally.