import express from 'express';
import { apiRouter } from './routes/apiRoutes.js';

export const app = express();
const allowedOrigins = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);

app.use(express.json({ limit: '32kb' }));
app.use((request, response, next) => {
  const origin = request.headers.origin;
  if (origin && !allowedOrigins.has(origin)) {
    response.status(403).json({ error: 'Local workspace only' });
    return;
  }
  next();
});

app.use('/api', apiRouter);

// Preserve the existing error response contract for the frontend.
const handleError: express.ErrorRequestHandler = (error: Error, _request, response, _next) => {
  console.error(error.message);
  response.status(400).json({ error: error.message });
};
app.use(handleError);
