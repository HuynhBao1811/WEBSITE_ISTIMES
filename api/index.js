const { app, connect } = require('../backend/server');
module.exports = async (req, res) => {
  try {
    await connect();
  } catch {
    return res.status(503).json({ message: 'Chưa kết nối được cơ sở dữ liệu.' });
  }
  const url = new URL(req.url, 'https://localhost');
  const route = url.searchParams.get('route');
  if (route) {
    url.searchParams.delete('route');
    req.url = '/api/' + route + url.search;
  }
  return app(req, res);
};
