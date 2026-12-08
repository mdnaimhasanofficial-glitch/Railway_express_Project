import app from './app';
import { connectDatabase } from './shared/db/database';
const port = process.env.PORT;

app.get('/', (req, res) => {
  res.send('Hello World!');
});

async function main(): Promise<void> {
  // Connect first: auth (better-auth) builds its MongoDB handle on the first
  // request, and boot must fail fast when the replica set is unreachable.
  await connectDatabase();

  app.listen(port, () => {
    console.log(`API listening on http://localhost:${port}`);
  });
}
main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
