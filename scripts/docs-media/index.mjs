import process from "node:process";
import { capture, record, startServer } from "./stage.mjs";
import { screenshots, videos } from "./scenes.mjs";

const requested = process.argv.slice(2);
const unknown = requested.filter((name) => !(name in videos) && !(name in screenshots));
if (unknown.length) throw new Error(`Unknown scene: ${unknown.join(", ")}`);
const wanted = (name) => !requested.length || requested.includes(name);

const { server, origin } = await startServer();
try {
  for (const [name, scene] of Object.entries(screenshots))
    if (wanted(name)) await capture(origin, name, scene);
  for (const [name, scene] of Object.entries(videos))
    if (wanted(name)) await record(origin, name, scene);
} finally {
  await server.close();
}
