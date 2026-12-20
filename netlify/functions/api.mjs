// Single serverless function behind /api/*. Data lives in Netlify Blobs (store "rigcheck").
import { getStore } from '@netlify/blobs';
import { handle } from '../lib/core.mjs';

export default async req => handle(req, getStore({ name: 'rigcheck', consistency: 'strong' }), {
  ADMIN_EMAIL: process.env.ADMIN_EMAIL,
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  SESSION_SECRET: process.env.SESSION_SECRET,
});

export const config = { path: '/api/*' };
