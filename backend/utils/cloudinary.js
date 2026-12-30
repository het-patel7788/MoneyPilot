const cloudinary = require('cloudinary').v2;

const RECEIPT_FOLDER = 'finance-tracker-receipts';

// Configure Cloudinary with your keys (env loaded in server.js)
cloudinary.config({
  cloud_name: process.env.CLOUD_NAME,
  api_key: process.env.CLOUD_API_KEY,
  api_secret: process.env.CLOUD_API_SECRET
});

const sanitizeUserSegment = (userId) => {
  if (typeof userId !== 'string') return '';
  return userId.replace(/[^a-zA-Z0-9_-]/g, '').substring(0, 64);
};

const getUserReceiptFolder = (userId) => {
  const segment = sanitizeUserSegment(userId);
  if (!segment) return RECEIPT_FOLDER;
  return `${RECEIPT_FOLDER}/${segment}`;
};

const extractPublicIdFromUrl = (url) => {
  if (typeof url !== 'string' || !url || url.length > 500) return null;

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname !== 'res.cloudinary.com') return null;

    const cloudName = process.env.CLOUD_NAME;
    if (cloudName && !parsed.pathname.startsWith(`/${cloudName}/image/upload/`)) {
      return null;
    }

    const uploadMarker = '/image/upload/';
    const uploadIdx = parsed.pathname.indexOf(uploadMarker);
    if (uploadIdx === -1) return null;

    let rest = parsed.pathname.slice(uploadIdx + uploadMarker.length);
    // Strip optional version prefix like "v1712345678/"
    rest = rest.replace(/^v\d+\//, '');

    const decoded = decodeURIComponent(rest);
    if (decoded.includes('..') || decoded.includes('\\')) return null;

    // Strip file extension
    const publicId = decoded.replace(/\.[^/.]+$/, '');

    // Only allow assets inside this app's receipt folder
    if (!publicId.startsWith(`${RECEIPT_FOLDER}/`)) return null;
    return publicId;
  } catch {
    return null;
  }
};

const isAllowedReceiptUrl = (url, userId = null) => {
  if (url === null || url === undefined || url === '') return true;
  const publicId = extractPublicIdFromUrl(url);
  if (!publicId) return false;

  if (userId) {
    const userPrefix = `${getUserReceiptFolder(userId)}/`;
    return publicId.startsWith(userPrefix);
  }

  return true;
};

const deleteReceiptByUrl = async (url, userId = null) => {
  const publicId = extractPublicIdFromUrl(url);
  if (!publicId) return;

  // Enforce ownership for user-scoped receipts while allowing cleanup of legacy flat receipts
  if (userId) {
    const relative = publicId.slice(`${RECEIPT_FOLDER}/`.length);
    const isScopedAsset = relative.includes('/');
    const expectedPrefix = `${getUserReceiptFolder(userId)}/`;
    if (isScopedAsset && !publicId.startsWith(expectedPrefix)) {
      console.warn('Blocked cross-user Cloudinary cleanup for', publicId);
      return;
    }
  }

  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
  } catch (err) {
    console.error('Cloudinary cleanup failed for', publicId, err.message);
  }
};

module.exports = cloudinary;
module.exports.RECEIPT_FOLDER = RECEIPT_FOLDER;
module.exports.getUserReceiptFolder = getUserReceiptFolder;
module.exports.isAllowedReceiptUrl = isAllowedReceiptUrl;
module.exports.deleteReceiptByUrl = deleteReceiptByUrl;