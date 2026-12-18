import Database from "better-sqlite3";

export class SqliteConnectivityProvider {
  static validate_config(location: string): string {
    if (location.trim().length === 0) {
      throw new TypeError("The SQLite database location must not be empty.");
    }

    return location;
  }

  // 
  static open_connection(location: string): unknown {
    return new Database(location);
  }
}
