import { execFile } from "child_process";
import { promisify } from "util";

/** The path under which Windows programs open `file`; on Windows, ctun names files as WSL sees them. */
export async function openablePath(file: string): Promise<string> {
  if (process.platform !== "win32" || !file.startsWith("/")) {
    return file;
  }
  const distro = process.env.CTUN_WSL_DISTRO;
  const distroArgs = distro ? ["-d", distro] : [];
  const { stdout } = await promisify(execFile)("wsl.exe", [...distroArgs, "-e", "wslpath", "-w", file], { windowsHide: true });
  return stdout.trim();
}
