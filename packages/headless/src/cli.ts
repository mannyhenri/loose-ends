import { runWorld } from "@loose-ends/sim";

function arg(args: string[], name: string, fallback?: string): string {
  const i = args.indexOf(`--${name}`);
  if (i >= 0 && args[i + 1] !== undefined) return args[i + 1]!;
  if (fallback !== undefined) return fallback;
  throw new Error(`missing --${name}`);
}

const [cmd, ...args] = process.argv.slice(2);

switch (cmd) {
  case "run": {
    const seed = Number(arg(args, "seed", "1"));
    const days = Number(arg(args, "days", "60"));
    const t0 = performance.now();
    const w = runWorld(seed, days);
    const ms = performance.now() - t0;
    console.log(`seed=${seed} days=${days} hash=${w.hash()} events=${w.log.length} ms=${ms.toFixed(1)}`);
    break;
  }
  default:
    console.log("usage: headless run --seed N --days D");
    process.exitCode = cmd ? 1 : 0;
}
