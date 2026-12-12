const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const multer = require("multer");

cloudinary.config({
  cloud_name: process.env.CLOUD_NAME,
  api_key: process.env.CLOUD_API_KEY,
  api_secret: process.env.CLOUD_API_SECRET
});


const storage = process.env.NODE_ENV === "test"
  ? multer.memoryStorage()
  : new CloudinaryStorage({
    cloudinary,
    params: {
      folder: "domus_DEV",
      allowed_formats: ["png", "jpg", "jpeg"],
    },
  });


module.exports = {
  cloudinary,
  storage
};
