const requireApiAuth = (req, res, next) => {
  const auth = typeof req.auth === 'function' ? req.auth() : null;
  const userId = auth?.userId;

  if (!userId) {
    return res.status(401).json({
      success: false,
      error: 'Unauthorized: Please sign in to continue.'
    });
  }

  req.userId = userId;
  return next();
};

module.exports = { requireApiAuth };