const express = require('express');
const router = express.Router();
const cloudinary = require('../utils/cloudinary');
const { getUserReceiptFolder } = require('../utils/cloudinary');
const { requireApiAuth } = require('../middleware/auth');

// @route   GET /api/upload/signature
// @desc    Get a user-scoped signature to upload directly to Cloudinary from Frontend
// @access  Private
router.get('/signature', requireApiAuth, (req, res) => {
  try {
    if (!process.env.CLOUD_NAME || !process.env.CLOUD_API_KEY || !process.env.CLOUD_API_SECRET) {
      return res.status(503).json({
        success: false,
        error: 'Receipt uploads are temporarily unavailable.'
      });
    }

    const timestamp = Math.round(new Date().getTime() / 1000);
    const folder = getUserReceiptFolder(req.userId);
    const allowedFormats = 'jpg,jpeg,png,webp';

    const signature = cloudinary.utils.api_sign_request(
      {
        allowed_formats: allowedFormats,
        folder,
        timestamp
      },
      process.env.CLOUD_API_SECRET
    );

    return res.status(200).json({
      timestamp,
      folder,
      allowedFormats,
      signature,
      cloudName: process.env.CLOUD_NAME,
      apiKey: process.env.CLOUD_API_KEY
    });
  } catch (error) {
    console.error('Cloudinary Signature Error:', error);
    return res.status(500).json({
      success: false,
      error: 'Could not generate upload signature'
    });
  }
});

module.exports = router;