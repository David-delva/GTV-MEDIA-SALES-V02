// =============================================================================
// GTV Media Sales — Point d'entrée du serveur Express
// =============================================================================

import 'dotenv/config';
import express from 'express';
import { Pool } from 'pg';
import { buildRouter } from './api/routes';
import { errorHandler } from './api/middleware/errorHandler';
import { NotificationService } from './api/services/NotificationService';

const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});
app.use(express.json({ limit: '12mb' }));

// Pool de connexions PostgreSQL — configuré via variables d'environnement
const db = new Pool({
  host:     process.env.DB_HOST     || 'localhost',
  port:     Number(process.env.DB_PORT) || 5432,
  database: process.env.DB_NAME     || 'gtv_media_sales',
  user:     process.env.DB_USER,      // [À CONFIGURER]
  password: process.env.DB_PASSWORD,  // [À CONFIGURER]
});

app.use('/api', buildRouter(db));

// Le errorHandler DOIT être le dernier middleware (signature à 4 paramètres)
app.use(errorHandler);

// Notification outbox: internal inbox is immediate; email delivery is retried by queue state.
const notificationService = new NotificationService(db);
const dispatchNotifications = () => notificationService.dispatchPending().catch((error) => console.error('Notification dispatch failed:', error));
const scheduleNotifications = () => notificationService.scheduleReminders().catch((error) => console.error('Notification scheduling failed:', error));
const cleanupLoginAttempts = async () => {
  try {
    await db.query('DELETE FROM auth_login_attempt WHERE expires_at <= NOW()');
    await db.query('DELETE FROM client_portal_login_attempt WHERE expires_at <= NOW()');
  } catch (error) {
    console.error('Login-attempt cleanup failed:', error);
  }
};
void dispatchNotifications();
void scheduleNotifications();
void cleanupLoginAttempts();
setInterval(dispatchNotifications, 30_000).unref();
setInterval(scheduleNotifications, 60 * 60_000).unref();
setInterval(cleanupLoginAttempts, 15 * 60_000).unref();

const PORT = process.env.PORT || 3000;
app.listen(Number(PORT), '0.0.0.0', () => console.log(`GTV Media Sales API - port ${PORT} - OK`));

export { app };
