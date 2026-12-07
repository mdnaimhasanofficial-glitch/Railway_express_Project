import app from './app';
import { connectDatabase } from './shared/db/database';
const port = process.env.PORT;

app.get('/', (req, res) => {
  res.send('Hello World!');
});

async function main(): Promise<void> {
  app.listen(port, async () => {
    await connectDatabase();

    console.log(`API listening on http://localhost:${port}`);
  });
}
main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
