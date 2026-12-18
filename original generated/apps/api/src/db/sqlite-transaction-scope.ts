import { AsyncLocalStorage } from "node:async_hooks";
import type Database from "better-sqlite3";
import type { ConcurrencyAndAtomicityContract } from "../validation/boundaryRules.js";

interface TransactionState {
  readonly context: AsyncLocalStorage<ActiveTransactionContext>;
  queue: Promise<void>;
}

interface ActiveTransactionContext {
  active: boolean;
}

const transactionStates = new WeakMap<Database.Database, TransactionState>();

function stateFor(connection: Database.Database): TransactionState {
  let state = transactionStates.get(connection);
  if (state === undefined) {
    state = {
      context: new AsyncLocalStorage<ActiveTransactionContext>(),
      queue: Promise.resolve(),
    };
    transactionStates.set(connection, state);
  }

  return state;
}

export class SqliteTransactionScope
  implements Pick<ConcurrencyAndAtomicityContract, "runTransaction">
{
  private readonly connection: Database.Database;
  private readonly transactionState: TransactionState;

  public constructor(connection: Database.Database) {
    this.connection = connection;
    this.transactionState = stateFor(connection);
  }

  public async run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.transactionState.context.getStore()?.active === true) {
      return operation();
    }

    const context: ActiveTransactionContext = { active: true };
    const transaction = this.transactionState.queue.then(() =>
      this.transactionState.context.run(context, async () => {
        try {
          return await this.executeTransaction(operation);
        } finally {
          context.active = false;
        }
      }),
    );
    this.transactionState.queue = transaction.then(
      () => undefined,
      () => undefined,
    );

    return transaction;
  }

  public runTransaction<T>(operation: () => Promise<T>): Promise<T> {
    return this.run(operation);
  }

  private async executeTransaction<T>(operation: () => Promise<T>): Promise<T> {
    this.connection.exec("BEGIN");

    try {
      const result = await operation();
      this.connection.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.connection.inTransaction) {
        this.connection.exec("ROLLBACK");
      }
      throw error;
    }
  }
}
