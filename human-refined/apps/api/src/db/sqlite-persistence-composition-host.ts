import Database from "better-sqlite3";
import { SQLiteDatastore } from "./sqlite-datastore.js";
import { SqliteTransactionScope } from "./sqlite-transaction-scope.js";

interface RegisteredSqliteParticipants {
  readonly connection: Database.Database;
  readonly sqlite_datastore: SQLiteDatastore;
  readonly sqlite_transaction_scope: SqliteTransactionScope;
}

export class SqlitePersistenceCompositionHost {
  private static registeredParticipants:
    | Readonly<RegisteredSqliteParticipants>
    | undefined = undefined;

  // 
  public static register_sqlite_participants(
    connection: unknown,
    datastore: SQLiteDatastore,
    transactionScope: SqliteTransactionScope,
  ): void {
    if (SqlitePersistenceCompositionHost.registeredParticipants !== undefined) {
      throw new Error(
        "SQLite persistence participant registration has already been frozen.",
      );
    }

    if (!(connection instanceof Database)) {
      throw new TypeError("A valid better-sqlite3 connection is required.");
    }

    const liveConnection: Database.Database = connection;

    if (!liveConnection.open) {
      throw new TypeError("The SQLite connection must be open.");
    }

    if (!(datastore instanceof SQLiteDatastore)) {
      throw new TypeError("A valid SQLiteDatastore instance is required.");
    }

    if (!(transactionScope instanceof SqliteTransactionScope)) {
      throw new TypeError("A valid SqliteTransactionScope instance is required.");
    }

    SqlitePersistenceCompositionHost.registeredParticipants = Object.freeze({
      connection: liveConnection,
      sqlite_datastore: datastore,
      sqlite_transaction_scope: transactionScope,
    });
  }
}

//
