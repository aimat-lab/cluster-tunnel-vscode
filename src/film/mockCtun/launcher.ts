import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

const MOCK_SCRIPT = path.resolve(__dirname, "main.js");

/**
 * Makes the one file `ctun.path` can point to: it starts the mock with this Node and
 * passes the arguments on. On Windows only an `.exe` starts without a shell.
 */
export function makeLauncher(folder: string): string {
  return process.platform === "win32" ? makeWindowsLauncher(folder) : makeShellLauncher(folder);
}

function makeShellLauncher(folder: string): string {
  const launcher = path.join(folder, "ctun");
  fs.writeFileSync(launcher, `#!/bin/sh\nexec "${process.execPath}" "${MOCK_SCRIPT}" "$@"\n`, { mode: 0o755 });
  return launcher;
}

/** Uses the C# compiler that comes with Windows. */
function makeWindowsLauncher(folder: string): string {
  const compiler = path.join(process.env.WINDIR ?? "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  const source = path.join(folder, "ctun.cs");
  const launcher = path.join(folder, "ctun.exe");
  fs.writeFileSync(source, WINDOWS_LAUNCHER_SOURCE);
  execFileSync(compiler, ["/nologo", `/out:${launcher}`, source], { windowsHide: true });
  return launcher;
}

/** The child shares the launcher's stdin, stdout and stderr. The raw command line keeps the quotes of the arguments. */
const WINDOWS_LAUNCHER_SOURCE = `
using System;
using System.Diagnostics;

static class Launcher {
  static int Main() {
    string commandLine = Environment.CommandLine;
    int programEnd = commandLine[0] == '"' ? commandLine.IndexOf('"', 1) + 1 : (commandLine + " ").IndexOf(' ');
    ProcessStartInfo start = new ProcessStartInfo(@"${process.execPath}", "\\"" + @"${MOCK_SCRIPT}" + "\\"" + commandLine.Substring(programEnd));
    start.UseShellExecute = false;
    using (Process mock = Process.Start(start)) {
      mock.WaitForExit();
      return mock.ExitCode;
    }
  }
}
`;
