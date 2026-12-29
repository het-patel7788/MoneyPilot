const cloudinary = require('cloudinary').v2;

const RECEIPT_FOLDER = 'finance-tracker-receipts';

// Configure Cloudinary with your keys (env loaded in server.js)
cloudinary.config({
  cloud_name: process.env.CLOUD_NAME,
  api_key: process.env.CLOUD_API_KEY,
  api_secret: process.env.CLOUD_API_SECRET
});

const isAllowedReceiptUrl = (url) => {
  if (url === null || url === undefined || url === '') return true;
  if (typeof url !== 'string' || url.length > 500) return false;

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.hostname !== 'res.cloudinary.com') return false;
    if (process.env.CLOUD_NAME && !parsed.pathname.startsWith(`/${process.env.CLOUD_NAME}/`)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
};

const extractPublicIdFromUrl = (url) => {
  if (!isAllowedReceiptUrl(url) || !url) return null;

  try {
    const parsed = new URL(url);
    const uploadMarker = '/upload/';
    const uploadIdx = parsed.pathname.indexOf(uploadMarker);
    if (uploadIdx === -1) return null;

    let rest = parsed.pathname.slice(uploadIdx + uploadMarker.length);
    // Strip optional version prefix like "v1712345678/"
    rest = rest.replace(/^v\d+\//, '');
    // Strip file extension
    const publicId = rest.replace(/\.[^/.]+$/, '');

    // Only delete assets inside this app's receipt folder
    if (!publicId.startsWith(`${RECEIPT_FOLDER}/`)) return null;
    return decodeURIComponent(publicId);
  } catch {
    return null;
  }
};

const deleteReceiptByUrl = async (url) => {
  const publicId = extractPublicIdFromUrl(url);
  if (!publicId) return;

  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
  } catch (err) {
    console.error('Cloudinary cleanup failed for', publicId, err.message);
  }
};

module.exports = cloudinary;
module.exports.RECEIPT_FOLDER = RECEIPT_FOLDER;
module.exports.isAllowedReceiptUrl = isAllowedReceiptUrl;
module.exports.deleteReceiptByUrl = deleteReceiptByUrl;