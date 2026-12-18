import mongoose from "mongoose";
import { env } from "./env.js";

let transactionSupport = false;

export async function connectDatabase(): Promise<void> {
  await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 7000,
    autoIndex: env.NODE_ENV !== "production",
  });

  const hello = await mongoose.connection.getClient().db().admin().command({ hello: 1 });
  transactionSupport = Boolean(hello.setName || hello.msg === "isdbgrid");
  console.info(JSON.stringify({
    event: "mongo_connected",
    readyState: mongoose.connection.readyState,
    topology: hello.msg === "isdbgrid" ? "sharded" : hello.setName ? "replica_set" : "standalone",
    transactionsSupported: transactionSupport,
  }));
}

export function supportsTransactions(): boolean {
  return transactionSupport;
}

export class TransactionsUnavailableError extends Error {
  constructor() {
    super("This operation requires MongoDB transaction support; connect to a replica set or sharded cluster.");
    this.name = "TransactionsUnavailableError";
  }
}

export async function inTransaction<T>(work: (session: mongoose.ClientSession) => Promise<T>): Promise<T> {
  if (!transactionSupport) throw new TransactionsUnavailableError();
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => { result = await work(session); });
    return result;
  } finally {
    await session.endSession();
  }
}
