const express = require('express');
const router = express.Router();
const cloudinary = require('../utils/cloudinary');
const { RECEIPT_FOLDER } = require('../utils/cloudinary');
const { requireApiAuth } = require('../middleware/auth');

// @route   GET /api/upload/signature
// @desc    Get a signature to upload directly to Cloudinary from Frontend
// @access  Private
router.get('/signature', requireApiAuth, (req, res) => {
  try {
    // 1. Define the parameters for the upload
    const timestamp = Math.round(new Date().getTime() / 1000);
    const folder = RECEIPT_FOLDER;
    const allowedFormats = 'jpg,jpeg,png,webp';

    // 2. Generate the Signature using the API Secret
    const signature = cloudinary.utils.api_sign_request(
      {
        allowed_formats: allowedFormats,
        folder: folder,
        timestamp: timestamp
      },
      process.env.CLOUD_API_SECRET
    );

    // 3. Send the "Permission Slip" back to Frontend
    return res.json({
      timestamp,
      folder,
      allowedFormats,
      signature,
      cloudName: process.env.CLOUD_NAME,
      apiKey: process.env.CLOUD_API_KEY
    });
  } catch (error) {
    console.error('Cloudinary Signature Error:', error);
    return res.status(500).json({ message: 'Could not generate upload signature' });
  }
});

module.exports = router;