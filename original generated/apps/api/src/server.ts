import { BackendRuntimeBootstrap } from "./backend-runtime-bootstrap.js";

interface ListenSettings {
  host: string;
  port: number;
}

function parseListenSettings(argumentsFromCommand: string[]): ListenSettings {
  let host: string | undefined;
  let port: number | undefined;

  for (let index = 0; index < argumentsFromCommand.length; index += 2) {
    const option = argumentsFromCommand[index];
    const value = argumentsFromCommand[index + 1];
    if (value === undefined) {
      throw new Error("The API listener requires both --host and --port values.");
    }
    if (option === "--host" && host === undefined && value.trim() === value && value !== "") {
      host = value;
    } else if (option === "--port" && port === undefined && /^\d+$/.test(value)) {
      const parsedPort = Number(value);
      if (Number.isSafeInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535) {
        port = parsedPort;
      }
    } else {
      throw new Error("Use the API listener arguments --host <host> --port <port>.");
    }
  }

  if (host === undefined || port === undefined) {
    throw new Error("Both --host and --port must be supplied; the API has no listener defaults.");
  }

  return { host, port };
}

async function startApplicationServer(): Promise<void> {
  const runtime = new BackendRuntimeBootstrap();
  let shutdownInProgress: Promise<void> | undefined;

  const shutdown = (): Promise<void> => {
    shutdownInProgress ??= runtime.shutdown();
    return shutdownInProgress;
  };

  try {
    const { host, port } = parseListenSettings(process.argv.slice(2));
    await runtime.initialize();
    const application = runtime.getFastifyApplication();
    await application.listen({ host, port });

    const formattedHost = host.includes(":") ? `[${host}]` : host;
    process.stdout.write(`API listening at http://${formattedHost}:${port}\n`);

    const handleSignal = (signal: NodeJS.Signals): void => {
      process.removeListener("SIGINT", handleInterrupt);
      process.removeListener("SIGTERM", handleTermination);
      process.exitCode = signal === "SIGINT" ? 130 : 0;
      void shutdown().catch((error: unknown) => {
        process.stderr.write(
          `API shutdown failed: ${error instanceof Error ? error.message : String(error)}\n`,
        );
        process.exitCode = 1;
      });
    };
    const handleInterrupt = (): void => handleSignal("SIGINT");
    const handleTermination = (): void => handleSignal("SIGTERM");
    process.once("SIGINT", handleInterrupt);
    process.once("SIGTERM", handleTermination);
  } catch (error: unknown) {
    try {
      await shutdown();
    } catch (shutdownError: unknown) {
      process.stderr.write(
        `API shutdown failed: ${shutdownError instanceof Error ? shutdownError.message : String(shutdownError)}\n`,
      );
    }

    process.stderr.write(
      `API startup failed: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}

await startApplicationServer();
