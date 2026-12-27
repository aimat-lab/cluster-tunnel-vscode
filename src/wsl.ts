import { execFile } from "child_process";
import { promisify } from "util";

/** The path under which Windows programs open `file`; on Windows, ctun names files as WSL sees them. */
export async function openablePath(file: string): Promise<string> {
  if (process.platform !== "win32" || !file.startsWith("/")) {
    return file;
  }
  return runInWsl("wslpath", "-w", file);
}

/** Claude Code's folder inside WSL, as a path in WSL; undefined without WSL or without the folder. */
export async function wslClaudeDir(): Promise<string | undefined> {
  try {
    return await runInWsl("sh", "-c", 'cd "${CLAUDE_CONFIG_DIR:-$HOME/.claude}" && pwd');
  } catch {
    return undefined;
  }
}

// VS Code refuses extensions Node's fs on `\\wsl.localhost` unless the user allows that host,
// so files in WSL are read and written by programs in WSL.

export async function readFileInWsl(file: string): Promise<string> {
  return runInWsl("cat", file);
}

/** Writes `file` and creates its folder if needed. */
export async function writeFileInWsl(file: string, text: string): Promise<void> {
  await startInWsl(["sh", "-c", 'mkdir -p "$(dirname "$1")" && cat > "$1"', "sh", file], text);
}

/** Runs a program in the WSL distro ctun uses and returns what it printed. */
async function runInWsl(...command: string[]): Promise<string> {
  return (await startInWsl(command)).trim();
}

async function startInWsl(command: string[], input = ""): Promise<string> {
  const distro = process.env.CTUN_WSL_DISTRO;
  const distroArgs = distro ? ["-d", distro] : [];
  const running = promisify(execFile)("wsl.exe", [...distroArgs, "-e", ...command], { windowsHide: true });
  running.child.stdin?.on("error", () => undefined); // A program that ends early also fails `running`.
  running.child.stdin?.end(input);
  return (await running).stdout;
}
