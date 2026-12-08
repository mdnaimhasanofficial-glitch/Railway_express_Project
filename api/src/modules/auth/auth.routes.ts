import { toNodeHandler } from 'better-auth/node';
import { Router } from 'express';
import { getAuth } from './auth';

const router = Router();
let nodeHandler: ReturnType<typeof toNodeHandler> | undefined;

// better-auth parses its own request body — this router is mounted in app.ts
// before express.json(). Express 5 wildcard: /api/auth/{*splat}.
router.all('/api/auth/{*splat}', (req, res) => {
  nodeHandler ??= toNodeHandler(getAuth());
  void nodeHandler(req, res);
});

export const authRouter = router;
