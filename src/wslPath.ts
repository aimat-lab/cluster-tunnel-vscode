import { execFile } from "child_process";
import { promisify } from "util";

/** The path under which Windows programs open `file`; on Windows, ctun names files as WSL sees them. */
export async function openablePath(file: string): Promise<string> {
  if (process.platform !== "win32" || !file.startsWith("/")) {
    return file;
  }
  return runInWsl("wslpath", "-w", file);
}

/** Claude Code's folder inside WSL, as a Windows path; undefined without WSL or without the folder. */
export async function wslClaudeDir(): Promise<string | undefined> {
  try {
    return await runInWsl("sh", "-c", 'cd "${CLAUDE_CONFIG_DIR:-$HOME/.claude}" && wslpath -w "$PWD"');
  } catch {
    return undefined;
  }
}

/** Runs a program in the WSL distro ctun uses and returns what it printed. */
async function runInWsl(...command: string[]): Promise<string> {
  const distro = process.env.CTUN_WSL_DISTRO;
  const distroArgs = distro ? ["-d", distro] : [];
  const { stdout } = await promisify(execFile)("wsl.exe", [...distroArgs, "-e", ...command], { windowsHide: true });
  return stdout.trim();
}
