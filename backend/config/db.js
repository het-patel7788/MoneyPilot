const mongoose = require('mongoose');

let dbPromise = null;

mongoose.connection.on('disconnected', () => {
  console.warn('⚠️ MongoDB disconnected. Will reconnect on next request.');
});

mongoose.connection.on('reconnected', () => {
  console.log('✅ MongoDB reconnected');
});

const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = (async () => {
    const maxRetries = 5;
    let retries = 0;

    while (retries < maxRetries) {
      try {
        await mongoose.connect(process.env.MONGO_URI, {
          serverSelectionTimeoutMS: 10000
        });
        console.log('✅ MongoDB Connected');
        return mongoose.connection;
      } catch (err) {
        retries++;
        console.error(`❌ Connection attempt ${retries} failed. Retrying in 5s...`);
        if (retries >= maxRetries) {
          throw err;
        }
        await new Promise((res) => setTimeout(res, 5000));
      }
    }
  })().finally(() => {
    // Always clear after settling so future disconnects trigger a fresh reconnect
    dbPromise = null;
  });

  return dbPromise;
};

const ensureDB = async (req, res, next) => {
  try {
    await connectDB();
    return next();
  } catch (err) {
    console.error('🔥 Database unavailable:', err);
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }
};

module.exports = {
  connectDB,
  ensureDB
};