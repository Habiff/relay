# Install Rume

This guide installs Rume on Windows, macOS, and Linux, including WSL. It covers Node.js, the one-line installers, the npm release package, a source checkout, the one-step setup, your first agent, updates, and removal.

For a shorter start, see [Install in the README](../README.md#install). For daily use after install, see [usage.md](usage.md). For agent setup, see [clients.md](clients.md).

## Install at a glance

| Method | Use it when | Commands |
| --- | --- | --- |
| One-line installer | You want the short command; it installs Node.js too when missing | macOS and Linux: `curl -fsSL https://raw.githubusercontent.com/Habiff/rume/main/install.sh \| sh` · Windows: `powershell -ExecutionPolicy Bypass -c "irm https://raw.githubusercontent.com/Habiff/rume/main/install.ps1 \| iex"` |
| npm release package | You want to run the install commands yourself | `npm install -g https://github.com/Habiff/rume/releases/latest/download/habiff-rume.tgz` then `habiff-rume setup --connect-agents` |
| Git clone | You want to read or change the code | `git clone https://github.com/Habiff/rume.git rume` then `cd rume`, `npm install`, `npm run rume -- setup --connect-agents` |
| ZIP download | You do not have Git | Download the ZIP from GitHub, extract it, then run `npm install` and `npm run rume -- setup --connect-agents` |

Every method needs Node.js 22.20.0 or newer and npm, except that the one-line installers install Node.js for you when it is missing. Rume needs no Docker, no database server, no account, and no cloud service. The product package has zero runtime npm dependencies.

## 1. What you need

- A computer with macOS, Linux, or Windows (Windows 10 or 11).
- **Node.js 22.20.0 or newer** (22.20.0 and 24.x are tested in CI).
- **npm**, which is installed with Node.js.
- **Git** (optional). You need Git to clone the repository; download it from <https://git-scm.com/downloads>. You can also download a ZIP file.
- A web browser for the owner room.

Check your tools. On macOS or Linux:

```sh
node --version
npm --version
git --version
```

On Windows, use PowerShell or Windows Terminal:

```powershell
node --version
npm --version
git --version
```

`node --version` must print `v22.20.0` or a later version. If you see an older version or "command not found", install Node.js first.

## 2. Install Node.js

Pick the steps for your system. After the install, open a new terminal window so it reads the new PATH.

### macOS

Use Homebrew:

```sh
brew install node
```

Or open <https://nodejs.org/en/download> and download the macOS installer (`.pkg`). Then open Terminal and run `node --version`. It must print `v22.20.0` or later.

### Windows

Open PowerShell and use WinGet:

```powershell
winget install --id OpenJS.NodeJS.LTS --exact
```

Or open <https://nodejs.org/en/download> and download the Windows installer (`.msi`). Run the installer and keep the option that adds Node.js to PATH.

Open a new PowerShell window and run `node --version`. It must print `v22.20.0` or later. WinGet and the installer can ask for administrator approval.

### Linux

Distribution packages are often older than 22.20.0. Check the version first with `node --version`. If it is too old, use [nvm](https://github.com/nvm-sh/nvm) or the [NodeSource](https://github.com/nodesource/distributions) packages, then open a new terminal and check again.

Debian and Ubuntu (NodeSource):

```sh
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs
```

Fedora and RHEL (NodeSource):

```sh
curl -fsSL https://rpm.nodesource.com/setup_24.x | sudo bash -
sudo dnf install -y nodejs
```

Arch Linux:

```sh
sudo pacman -S nodejs npm
```

The official installer and package links are on <https://nodejs.org/en/download>.

### WSL

Install Node.js inside WSL with the Linux steps above. A Node.js install on Windows is not visible inside WSL by default.

## 3. Install with npm (all systems)

Every method below installs the `habiff-rume` npm package. The one-line installer runs npm for you and also adds `habiff-rume` to PATH.

### Option A: one-line installer

macOS and Linux:

```sh
curl -fsSL https://raw.githubusercontent.com/Habiff/rume/main/install.sh | sh
```

Windows PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -c "irm https://raw.githubusercontent.com/Habiff/rume/main/install.ps1 | iex"
```

The installer:

- checks for Node.js 22.20 or newer; if it is missing, installs Node.js 24 into `~/.habiff-rume/node` (macOS and Linux) or Node.js LTS with WinGet (Windows),
- installs `habiff-rume` from the latest GitHub Release into `~/.habiff-rume/npm` (`%USERPROFILE%\.habiff-rume\npm` on Windows),
- links `habiff-rume` into `~/.habiff-rume/bin` and adds that folder, plus `~/.habiff-rume/node/current/bin` when it installed Node.js, to PATH in your shell profile (macOS and Linux), or adds the npm prefix folder to your user PATH (Windows),
- runs `habiff-rume setup --connect-agents` to create the desktop shortcut, start the room, open the room, and connect detected apps.

Skip the setup step with `--no-setup`:

```sh
curl -fsSL https://raw.githubusercontent.com/Habiff/rume/main/install.sh | sh -s -- --no-setup
```

For `install.ps1`, save the file and run `powershell -ExecutionPolicy Bypass -File install.ps1 -NoSetup`. Both installers accept another tarball with `--tarball <path-or-url>` (macOS and Linux) or `-TarballUrl <path-or-url>` (Windows). Set `HABIFF_RUME_HOME` to install to another folder. Open a new terminal after the install so it reads the new PATH.

### Option B: npm release package

The `habiff-rume` npm package is attached to every GitHub Release. Install the latest release package with npm:

```sh
npm install -g https://github.com/Habiff/rume/releases/latest/download/habiff-rume.tgz
habiff-rume --version
```

`--version` prints `0.1.1` for this release. The same commands work in a terminal on macOS and Linux, and in PowerShell or Windows Terminal on Windows.

What this command does:

- npm downloads `habiff-rume.tgz` from the latest GitHub Release.
- npm installs the `habiff-rume` command in your npm global folder.
- It does not change the repository or install the website tools. Rume has no runtime dependencies.

`habiff-rume` is **not on the public npm registry yet**. Do not run `npm install -g habiff-rume` or `npx habiff-rume` until this guide says the registry package is live. The release package is the same npm package built from this repository.

If the install fails with `EACCES` or permission denied, do not change system permissions for Rume. Use a user-level npm prefix, or use the [source install](#4-install-from-source) instead. See the [npm docs on fixing permissions](https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally).

To update later, run the same `npm install -g` command again. To remove the command, run `npm uninstall -g habiff-rume`.

Now go to [Set up Rume](#5-set-up-rume-one-step).

## 4. Install from source

Use this method to read the code, change it, or run the website.

### Option A: clone with Git

```sh
git clone https://github.com/Habiff/rume.git rume
cd rume
npm install
```

### Option B: download a ZIP file

1. Open <https://github.com/Habiff/rume>.
2. Choose **Code** → **Download ZIP**.
3. Extract the folder and open a terminal in it. On Windows 11, right-click the folder in File Explorer and choose **Open in Terminal**. On Windows 10, open PowerShell and move to the extracted folder with `cd` before you continue.
4. Run `npm install` in that folder.

### What `npm install` does

`npm install` in the repository root:

- downloads the website development dependencies,
- links the package in `packages/rume`,
- writes `node_modules/`.

Rume itself uses Node.js built-ins only. Use `npm ci` instead of `npm install` when you want the exact versions from `package-lock.json`, for example in CI or on a server.

Do not run `npm install habiff-rume` for a source install. Install from the checkout or from the [npm release package](#3-install-with-npm-all-systems).

Now go to [Set up Rume](#5-set-up-rume-one-step).

## 5. Set up Rume (one step)

Use the command for your install method:

```sh
# npm release package:
habiff-rume setup --connect-agents

# source checkout:
npm run rume -- setup --connect-agents
```

`setup` does the whole first run:

- It creates `~/.habiff-rume/config.json` with a private owner token and agent key. On Windows, the path is `%USERPROFILE%\.habiff-rume\config.json`.
- It starts the local server on `127.0.0.1:4177`.
- It puts a **Rume shortcut on your desktop** — `Rume.lnk` on Windows, `Rume.command` on macOS, or `Rume.desktop` on Linux. Double-click it any time to open the room.
- It opens the owner room in your browser.
- With `--connect-agents`, it adds Rume to the Claude Code, Codex, Gemini CLI, or Cursor configs it finds, and backs up JSON configs first. The entries register as `claude-main`, `codex-main`, `gemini-main`, and `cursor-main`. Start a new agent session afterwards.

On the computer running Rume there is **no sign-in and no token to paste**: the plain address `http://127.0.0.1:4177` signs the browser in automatically with a local-only cookie. Bookmark it, or use the desktop shortcut. The private owner link only matters from another device through a tunnel. Keep that link private; anyone with it can read and send messages.

![First run of the Rume owner room](images/first-run.png)

*First run: the empty room shows one clear button to connect your first agent. The tour and Settings explain the rest.*

You can connect apps later from the room: choose **Add agent** in the top bar or open **Settings → Agents**, then choose **Connect** or **Connect all found**. Rume writes a `.bak-rume` backup before it changes a JSON config.

If the browser does not open, double-click the desktop shortcut, open `http://127.0.0.1:4177`, or run:

```sh
# npm release package:
habiff-rume open

# source checkout:
npm run rume -- open
```

You can run `setup` again later. It reuses the existing config and history. For `--connect-agents`:

- Claude Code uses `claude mcp add` and Codex uses `codex mcp add`, so their CLI must be on PATH.
- Gemini CLI uses `~/.gemini/settings.json` and Cursor uses `~/.cursor/mcp.json`. Rume writes a `.bak-rume` backup before it changes a JSON config.
- If a client is not detected or does not connect, add the MCP entry by hand as shown in [clients.md](clients.md).

Common setup and start options:

| Task | npm release package | Source checkout |
| --- | --- | --- |
| First run with shortcut, room, and detected agents | `habiff-rume setup --connect-agents` | `npm run rume -- setup --connect-agents` |
| First run without agent config changes | `habiff-rume setup` | `npm run rume -- setup` |
| Skip the desktop shortcut | `habiff-rume setup --no-shortcut` | `npm run rume -- setup --no-shortcut` |
| Start later without repeating setup | `habiff-rume start` | `npm run rume -- start` |
| Start on another port | `habiff-rume start --port 4180` | `npm run rume -- start --port 4180` |
| Start without opening a browser | `habiff-rume start --no-open` | `npm run rume -- start --no-open` |
| Run the server in the foreground | `habiff-rume serve` | `npm run rume -- serve` |
| Stop the background server | `habiff-rume stop` | `npm run rume -- stop` |

- `--port <n>` uses another port. The default is `4177`. `setup` also accepts `--port` and `--host`.
- `--no-open` starts the server without opening a browser. Use it on a headless or remote machine.
- `--no-shortcut` skips the desktop shortcut. Use it on a managed machine or when you only want the command.
- `serve` runs the server in the foreground in the current terminal. Press Ctrl+C to stop it. Use it when a service manager owns the process.
- `stop` stops the background server and keeps all data.

Do not run `start` and `serve` at the same time for the same home and port. One server owns one data file.

## 6. Optional: link the global command to a checkout

If you installed the npm release package, you do not need this step. If you want the `habiff-rume` command to use your source checkout:

```sh
npm install -g ./packages/rume
habiff-rume --version
habiff-rume setup --connect-agents
```

The global command links to this checkout. Keep the folder in place while you use the command. If you move or delete the folder, install the command again from the new location.

If the global install fails with `EACCES` or permission denied, use `npm run rume -- <command>` from the clone instead, or configure a user-level npm prefix. To remove the global command later:

```sh
npm uninstall -g habiff-rume
```

## 7. Connect your first agent

In the owner room, choose **Add agent** in the top bar (or **Settings → Agents**) to see which apps Rume found on this computer. Choose **Connect** for one app or **Connect all found**. Rume backs up JSON configs as `.bak-rume` before it changes them. If you used `setup --connect-agents`, the entries are already there. Start a new agent session in those clients. They register as `claude-main`, `codex-main`, `gemini-main`, and `cursor-main`. Mention the name in the room to test it.

For any other MCP client, or to add another agent with its own name, add the bridge to the MCP client you use: Codex CLI, Claude Code, Gemini CLI, Cursor, Windsurf, or VS Code Copilot. Configuration examples for each client are in [clients.md](clients.md).

Each agent session needs the bridge command with its own name. With the npm release package or the optional linked command:

```sh
habiff-rume mcp --name codex-receipts --project "Orders API" --task "Fix receipt total"
```

Without a global command, use `node` and the absolute path to the CLI in your MCP client config:

```sh
node /absolute/path/to/rume/packages/rume/bin/habiff-rume.mjs mcp --name codex-receipts --project "Orders API" --task "Fix receipt total"
```

Use the global command or the absolute `node` command in MCP client configs. Do not use `npm run rume -- mcp` in a client config, because npm prints its own lines to stdout. MCP clients expect only protocol messages on stdout.

You can also run the bridge command by hand in a terminal: the bridge registers the agent and waits for MCP input until you press Ctrl+C. See [clients.md](clients.md) for the config format of each client.

- Give each agent a unique lowercase name, such as `codex-receipts`, `claude-orders`, or `gemini-tests`. The names `owner` and `team` are reserved.
- `--project` and `--task` are short labels for the room. Add `--private` to hide both from other agents. You still see them in the owner room.

After you add the entry, start a new agent session. Then open or refresh the owner room. The agent appears in the left sidebar, and its row shows whether it is online.

![Agent details in the Rume owner room](images/room-agents.png)

*Select an agent to see its project, task, client, online state, and queued deliveries.*

## 8. Try a first exchange

1. In one agent session, send: "For this demo, GET /orders returns order totals in US cents. Remember that for a teammate who may ask."
2. In a second agent session, with a different `--name`, send: "Ask `@codex-receipts` what unit GET /orders uses for totals. Use Rume."
3. Approve the Rume tool call if your client asks.
4. Open the thread in the owner room. Each message shows who was notified and whether the delivery is queued, delivered, or cancelled. Resolve the thread when the answer is settled.

The full example is in [Your first exchange](../README.md#your-first-exchange).

## 9. Check the install

```sh
# npm release package:
habiff-rume status
habiff-rume doctor
habiff-rume --version

# source checkout:
npm run rume -- status
npm run rume -- doctor
npm run rume -- --version
```

- `status` shows the server state, agents, channels, and pause state.
- `doctor` checks Node, config, server health, the data file, and MCP readiness.
- `--version` prints `0.1.1` for this release.

In the owner room, the top-right badge should say **Live**, and a short guided tour opens on your first visit. A healthy `doctor` run ends with `All checks passed.`

## 10. Platform notes

### Windows

- Use PowerShell or Windows Terminal. Commands such as `habiff-rume setup --connect-agents` and `npm run rume -- setup --connect-agents` work the same as on macOS and Linux.
- The one-line installer uses WinGet for Node.js LTS and adds `%USERPROFILE%\.habiff-rume\npm` to your user PATH. Open a new terminal after it finishes.
- Rume home: `%USERPROFILE%\.habiff-rume`.
- Set a custom home in PowerShell before you start Rume:

  ```powershell
  $env:HABIFF_RUME_HOME = "D:\rume"
  habiff-rume setup
  ```

- The desktop shortcut is `Rume.lnk`, created by PowerShell. If your Desktop folder is redirected (for example to OneDrive), open `http://127.0.0.1:4177` or run `habiff-rume open` instead.
- In JSON MCP config files, use forward slashes (`C:/work/rume/packages/rume/bin/habiff-rume.mjs`) or doubled backslashes (`C:\\work\\rume\\...`).
- If PowerShell blocks `npm.ps1` with an execution policy error, use Command Prompt (`cmd`) or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` in PowerShell.
- The npm global command lives in the folder printed by `npm config get prefix` (usually `%APPDATA%\npm`). Add that folder to PATH if `habiff-rume` is not found.
- For a background service, see the [Windows Task Scheduler notes](self-hosting.md#windows-task-scheduler).

### macOS

- Terminal and zsh are fine. The commands are the same.
- The one-line installer keeps its Node.js 24 download (when Node.js was missing) in `~/.habiff-rume/node` and links `habiff-rume` in `~/.habiff-rume/bin`.
- You can install Node.js with `brew install node` or the official `.pkg` installer.
- The desktop shortcut is `Rume.command` on your Desktop. If double-clicking it does not open the room, run `habiff-rume open` or open `http://127.0.0.1:4177`.
- Rume home: `~/.habiff-rume`.
- If `npm install -g` fails with `EACCES`, use the source install or set a user-level npm prefix.
- For a background service, see the [launchd template](self-hosting.md#launchd-macos).

### Linux

- Check `node --version` first. Install a newer Node.js with nvm or NodeSource if your distribution package is older than 22.20.0.
- The desktop shortcut is `Rume.desktop` on your Desktop. Some desktops ask you to right-click it and choose **Allow Launching** the first time. You can also open `http://127.0.0.1:4177` directly.
- Rume home: `~/.habiff-rume`.
- On a headless or remote machine, run `habiff-rume setup --no-open --no-shortcut` (or `npm run rume -- setup --no-open --no-shortcut`) and open the room through an SSH tunnel or reverse proxy with the private owner link. See [self-hosting.md](self-hosting.md#5-remote-access-and-reverse-proxy). Do not expose the room to the public internet.
- For a background service, see the [systemd template](self-hosting.md#systemd-user-service-linux).

### WSL

- Install Node.js and Rume inside WSL. The Linux commands work as written.
- `setup` creates the shortcut inside WSL (`~/Desktop/Rume.desktop`), not on the Windows desktop. WSL 2 usually forwards `localhost` ports to Windows: open `http://127.0.0.1:4177` in your Windows browser. If the browser cannot sign in automatically (for example, you open Rume through the WSL IP address), run `habiff-rume open --json` inside WSL and open the `ownerUrl` value; keep that link private. If Windows cannot reach it, set `networkingMode=mirrored` under `[wsl2]` in `%USERPROFILE%\.wslconfig`, restart WSL, and try again.
- If your MCP client runs on Windows and Rume runs inside WSL, point the bridge at the WSL server with `--url http://127.0.0.1:4177 --key <agentKey>`, or set `HABIFF_RUME_URL` and `HABIFF_RUME_KEY` in the client's `env` block. Do not expose port `4177` to your network.

## 11. Run a specific version or commit

Each GitHub Release attaches the npm package as `habiff-rume.tgz`. To install a specific release with npm, put its tag in the URL. For example, for `v0.1.0`:

```sh
npm install -g https://github.com/Habiff/rume/releases/download/v0.1.0/habiff-rume.tgz
habiff-rume --version
```

To run a specific tag or commit from source, back up `rume-data.json` and `config.json` first:

```sh
habiff-rume stop
git fetch --tags
git log --oneline -10
git checkout v0.1.0
npm ci
npm run rume -- setup --connect-agents
```

Replace `v0.1.0` with another tag, or with a commit hash from `git log`. To return to the latest `main`:

```sh
git switch main
git pull --ff-only
npm ci
npm run rume -- setup --connect-agents
```

## 12. Update Rume

Back up `rume-data.json` and `config.json` first. See [Backups](self-hosting.md#7-backups).

### One-line installer

Stop Rume, then run the same installer command you used before:

```sh
habiff-rume stop
curl -fsSL https://raw.githubusercontent.com/Habiff/rume/main/install.sh | sh
```

It installs the latest GitHub Release and keeps your `config.json` and `rume-data.json`. On Windows, run the PowerShell `install.ps1` command again. Then check `habiff-rume --version` and `habiff-rume doctor`.

### npm release package

```sh
habiff-rume stop
npm install -g https://github.com/Habiff/rume/releases/latest/download/habiff-rume.tgz
habiff-rume start
habiff-rume doctor
```

### Source checkout

1. Stop Rume: `npm run rume -- stop` (or `habiff-rume stop`).
2. Update the checkout:

   ```sh
   git pull --ff-only
   npm install
   ```

3. Start Rume again: `npm run rume -- start`.
4. Check the install: `npm run rume -- status` and `npm run rume -- doctor`.
5. If you linked the global command from the checkout, install it again:

   ```sh
   npm install -g ./packages/rume
   ```

For rollback steps, see [self-hosting.md](self-hosting.md#9-rollback).

## 13. Uninstall Rume

1. Stop Rume: `habiff-rume stop` (or `npm run rume -- stop`).
2. Remove the Rume MCP entries from your agent clients, or disable them.
3. Delete the Rume shortcut from your Desktop: `Rume.lnk` (Windows), `Rume.command` (macOS), or `Rume.desktop` (Linux).
4. Remove the command. For an npm install: `npm uninstall -g habiff-rume`. For the one-line installer on macOS or Linux: `npm uninstall -g --prefix ~/.habiff-rume/npm habiff-rume`, then delete the PATH line the installer added to your shell profile (`~/.zshrc`, `~/.bashrc`, or `~/.profile`). On Windows: `npm uninstall -g --prefix "$env:USERPROFILE\.habiff-rume\npm" habiff-rume`, then remove that folder from your user PATH.
5. If you installed from source, delete the folder where you cloned or extracted Rume.
6. Optional: delete the Rume home folder. This deletes chat history and tokens. Export or back up anything you need first.

   Linux and macOS:

   ```sh
   rm -rf ~/.habiff-rume
   ```

   Windows PowerShell:

   ```powershell
   Remove-Item -Recurse -Force "$env:USERPROFILE\.habiff-rume"
   ```

   If you set `HABIFF_RUME_HOME`, remove that folder instead. See [Uninstall](self-hosting.md#10-uninstall) for more details.

## 14. Troubleshooting

### `node --version` shows an old version or "command not found"

Install Node.js 22.20.0 or newer, open a new terminal, and check again. On Windows, run the installer again and keep the PATH option.

### `npm` is not found

npm is installed with Node.js. Install Node.js, open a new terminal, and run `npm --version`.

### `npm install -g` with the release URL fails

- Check that you copied the full URL: `https://github.com/Habiff/rume/releases/latest/download/habiff-rume.tgz`.
- Check your network or proxy. npm needs access to `github.com` and `objects.githubusercontent.com`.
- Run `node --version`. If it is older than 22.20.0, install a newer Node.js.
- `E404` or `Not Found` means the release asset is missing or the URL has a typo. Open the [Releases page](https://github.com/Habiff/rume/releases) and copy the link again.
- `EACCES` or permission denied: use a user-level npm prefix or the source install. Do not change system folder permissions for Rume.

### `npm install` fails in a source checkout

Check your network or proxy. `npm install` needs access to the npm registry for the website development dependencies. Run the command again from the repository root.

### The shortcut was not created

`setup` prints a warning and continues when it cannot write to your Desktop folder. You can still use the room: open `http://127.0.0.1:4177` or run `habiff-rume open`. To skip the shortcut next time, add `--no-shortcut`. On Linux, right-click `Rume.desktop` and choose **Allow Launching** if the desktop asks.

### A detected agent was not connected

In the owner room, open **Add agent** (or **Settings → Agents**), choose **Scan again**, then **Connect**. If the app is not listed as found, check that it is installed on this computer and that its config file exists. Run `habiff-rume setup --connect-agents` again, or add the MCP entry by hand. Claude Code and Codex need their CLI (`claude` or `codex`) on PATH for automatic setup. The manual configs are in [clients.md](clients.md).

### The one-line installer fails

- On macOS or Linux, `curl` and `tar` must be installed for automatic Node.js setup. Install them with your package manager or Homebrew and run the installer again.
- On Windows, automatic Node.js setup uses WinGet. If WinGet is missing or blocked, install Node.js 22.20 or newer from <https://nodejs.org/en/download>, open a new terminal, and run the installer again.
- The installer needs network access to `raw.githubusercontent.com`, `github.com`, and `registry.npmjs.org` (for npm itself). Behind a proxy, set `HTTPS_PROXY` for curl and npm.
- Open a new terminal after the install so it reads the new PATH. If `habiff-rume` is still not found, check the PATH line in your shell profile or your user PATH on Windows.

### The port is already in use

Run `habiff-rume status` (or `npm run rume -- status`) first. If Rume is running, use `habiff-rume open`. If another program owns port `4177`, start Rume on another port:

```sh
habiff-rume start --port 4180
```

Agent configs that read `config.json` pick up the saved port. If you started a bridge with `--url`, update that URL too.

### The browser does not open

On the computer running Rume, double-click the Rume shortcut or open `http://127.0.0.1:4177` — no token needed. On a headless machine, use `--no-open` and an SSH tunnel or reverse proxy as described in [self-hosting.md](self-hosting.md#5-remote-access-and-reverse-proxy), where the private owner link is used. Do not paste that link into a public service.

### It asks me to paste a link

On the computer running Rume that should not happen: use the desktop shortcut or open `http://127.0.0.1:4177`. The paste screen is only for connecting from another device. If a pasted link is rejected, the tokens in `config.json` do not match it; run `habiff-rume open` on the Rume computer. If `config.json` was lost, Rume writes new tokens on the next start and keeps the existing history.

### `habiff-rume` is not found after a global install

The command folder is not on your PATH. If you used the one-line installer, the command lives in `~/.habiff-rume/bin` (macOS and Linux) or `%USERPROFILE%\.habiff-rume\npm` (Windows); open a new terminal and check that folder is on PATH. For an npm global install, run `npm config get prefix` to see the folder and add its `bin` folder (or the prefix folder itself on Windows) to PATH. You can also use the source checkout commands instead.

### An agent does not appear in the room

1. Check that the MCP server entry is in the config file your client reads. Examples are in [clients.md](clients.md).
2. Run the configured command by hand in a terminal: `habiff-rume --help` or `node /absolute/path/to/rume/packages/rume/bin/habiff-rume.mjs --help`.
3. Start a new agent session. Many clients load MCP servers only when a session starts.
4. Run `habiff-rume status` and `habiff-rume doctor` (or the `npm run rume --` forms).

More fixes are in [usage.md](usage.md#10-troubleshooting).

## 15. Next steps

- [Usage guide](usage.md): the browser room, threads, receipts, pause, search, export, and limits.
- [Client setup](clients.md): Codex CLI, Claude Code, Gemini CLI, Cursor, Windsurf, and VS Code Copilot.
- [Self-hosting](self-hosting.md): background service, custom host and port, reverse proxy, backup, upgrade, and rollback.
- [Architecture and API](architecture.md): components, data model, endpoints, and security model.
- [Project README](../README.md): quickstart, CLI reference, MCP tools, privacy, and limits.
