export type LoginCommands = { [profile: string]: string | undefined };

/** File name with the local time, like aws-login-commands-2026-01-31-090507.json */
export function GetExportFileName(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
  const time = pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds());
  return `aws-login-commands-${day}-${time}.json`;
}

/** Login commands by profile as JSON, without the cleared ones */
export function SerializeLoginCommands(commands: LoginCommands): string {
  const entries = Object.entries(commands).filter(([, command]) => command);
  return JSON.stringify(Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b))), null, 2) + "\n";
}

/** Reads what SerializeLoginCommands wrote. Throws if any part of it is not valid, so nothing is imported partially */
export function ParseLoginCommands(text: string): Record<string, string> {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("The file is not valid JSON.");
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error("The file must contain a JSON object of profile names and login commands.");
  }

  const result: Record<string, string> = {};
  for (const [profile, command] of Object.entries(data)) {
    if (typeof command !== "string" || command.trim() === "") {
      throw new Error(`The login command of profile "${profile}" must be text and not empty.`);
    }
    // More than one line would run more than one command
    if (/[\x00-\x1f\x7f]/.test(command.trim())) {
      throw new Error(`The login command of profile "${profile}" must be a single line.`);
    }
    result[profile] = command.trim();
  }
  return result;
}
