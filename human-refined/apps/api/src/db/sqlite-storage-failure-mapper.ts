import Database from "better-sqlite3";

type SqliteError = InstanceType<typeof Database.SqliteError>;

class TemporaryPersistenceUnavailableError extends Error {
  public constructor(cause: SqliteError) {
    super("SQLite persistence is temporarily unavailable.", { cause });
    this.name = "TemporaryPersistenceUnavailableError";
  }
}

export class SqliteStorageFailureMapper {
  public static normalizePersistenceFailure(error: unknown): Error {
    if (!(error instanceof Error)) {
      throw new TypeError("SQLite persistence failure must be an Error instance.");
    }

    if (!(error instanceof Database.SqliteError)) {
      return error;
    }

    // A failed SQLite persistence operation is normalized only after its
    // transaction has rolled back so operation handlers can return the
    // documented temporary-persistence response for any database write
    // failure, including a constraint raised by the durable commit.
    return new TemporaryPersistenceUnavailableError(error);
  }
}

// 
