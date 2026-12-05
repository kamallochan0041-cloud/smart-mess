const path = require('node:path');
const express = require('express');

const app = express();
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/meals', require('./src/routes/meals'));
app.use('/api', require('./src/routes/student'));
app.use('/api', require('./src/routes/admin'));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// One place that turns errors into JSON replies.
app.use((error, req, res, next) => {
  const status = error.status || 500;
  if (status === 500) console.error(error);
  res.status(status).json({ error: status === 500 ? 'Something went wrong on the server' : error.message });
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Smart Mess running at http://localhost:${port}`));
