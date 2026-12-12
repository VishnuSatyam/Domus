function createCloudinaryStorage(cloudinary, params) {
  if (!cloudinary || !cloudinary.uploader) {
    throw new Error("A Cloudinary uploader is required.");
  }

  return {
    _handleFile(req, file, callback) {
      let completed = false;
      let uploadStream;

      const finish = (error, info) => {
        if (completed) return;
        completed = true;
        callback(error, info);
      };

      try {
        uploadStream = cloudinary.uploader.upload_stream(params, (error, result) => {
          if (error) return finish(error);
          if (!result || !result.secure_url || !result.public_id) {
            return finish(new Error("Cloudinary returned incomplete upload metadata."));
          }

          return finish(null, {
            path: result.secure_url,
            filename: result.public_id,
            publicId: result.public_id,
            size: result.bytes,
          });
        });

        uploadStream.on("error", finish);
        file.stream.on("error", (error) => {
          finish(error);
          if (!uploadStream.destroyed) uploadStream.destroy();
        });
        file.stream.pipe(uploadStream);
      } catch (error) {
        finish(error);
      }
    },

    _removeFile(req, file, callback) {
      const publicId = file.publicId || file.filename;
      if (!publicId) {
        callback(new Error("The uploaded Cloudinary asset has no public ID."));
        return;
      }

      let removal;
      try {
        removal = cloudinary.uploader.destroy(publicId, { resource_type: "image" });
      } catch (error) {
        callback(error);
        return;
      }

      Promise.resolve(removal).then((result) => {
        if (!result || (result.result !== "ok" && result.result !== "not found")) {
          callback(new Error("Cloudinary did not confirm asset removal."));
          return;
        }
        callback(null);
      }, callback);
    },
  };
}

module.exports = createCloudinaryStorage;
