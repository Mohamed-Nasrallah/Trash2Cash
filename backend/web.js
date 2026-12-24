import express from 'express';
import { fileURLToPath } from 'node:url';

const site = express();
const pages = fileURLToPath(new URL('../frontend/HTML-CSS-JavaScript/', import.meta.url));
const maps = fileURLToPath(new URL('../shared/maps-link.mjs', import.meta.url));

site.get('/javascript/maps-link.mjs', (_req, res) => res.sendFile(maps));
site.use(express.static(pages));
site.get(['/plans', '/login', '/register', '/dashboard', '/leaderboard', '/book',
  '/track', '/rewards', '/profile', '/admin', '/payment/:planId'], (req, res) => {
  res.redirect('/#' + req.path.slice(1));
});
site.listen(5173, 'localhost', () => console.log('Website running on http://localhost:5173'));
