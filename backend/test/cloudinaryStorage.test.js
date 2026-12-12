const assert = require("node:assert/strict");
const { Readable, Writable } = require("node:stream");
const test = require("node:test");
const createCloudinaryStorage = require("../utils/cloudinaryStorage.js");

function makeFile(stream) {
  return { stream };
}

test("Cloudinary storage streams uploads and returns Multer metadata", async () => {
  const options = { folder: "domus_DEV", allowed_formats: ["png", "jpg", "jpeg"] };
  let receivedOptions;
  let receivedData = "";
  const cloudinary = {
    uploader: {
      upload_stream(uploadOptions, callback) {
        receivedOptions = uploadOptions;
        return new Writable({
          write(chunk, encoding, done) {
            receivedData += chunk.toString();
            done();
          },
          final(done) {
            callback(null, {
              secure_url: "https://res.cloudinary.com/demo/image/upload/sample.jpg",
              public_id: "domus_DEV/sample",
              bytes: 17,
            });
            done();
          },
        });
      },
    },
  };
  const storage = createCloudinaryStorage(cloudinary, options);
  const info = await new Promise((resolve, reject) => {
    storage._handleFile({}, makeFile(Readable.from("sample image")), (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
  });

  assert.deepEqual(receivedOptions, options);
  assert.equal(receivedData, "sample image");
  assert.deepEqual(info, {
    path: "https://res.cloudinary.com/demo/image/upload/sample.jpg",
    filename: "domus_DEV/sample",
    publicId: "domus_DEV/sample",
    size: 17,
  });
});

test("Cloudinary storage reports upload failures once", async () => {
  const uploadError = new Error("Cloudinary upload failed");
  const cloudinary = {
    uploader: {
      upload_stream(options, callback) {
        const stream = new Writable({ write(chunk, encoding, done) { done(); } });
        stream.on("finish", () => callback(uploadError));
        return stream;
      },
    },
  };
  let callbackCount = 0;
  const error = await new Promise((resolve) => {
    createCloudinaryStorage(cloudinary, {})._handleFile(
      {},
      makeFile(Readable.from("sample")),
      (uploadFailure) => {
        callbackCount += 1;
        resolve(uploadFailure);
      },
    );
  });

  assert.equal(error, uploadError);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(callbackCount, 1);
});

test("Cloudinary storage reports incoming stream failures", async () => {
  const inputError = new Error("Incoming upload stream failed");
  let callbackCount = 0;
  const source = new Readable({
    read() {
      this.destroy(inputError);
    },
  });
  const cloudinary = {
    uploader: {
      upload_stream() {
        return new Writable({ write(chunk, encoding, done) { done(); } });
      },
    },
  };
  const error = await new Promise((resolve) => {
    createCloudinaryStorage(cloudinary, {})._handleFile({}, makeFile(source), (uploadFailure) => {
      callbackCount += 1;
      resolve(uploadFailure);
    });
  });

  assert.equal(error, inputError);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(callbackCount, 1);
});

test("Cloudinary storage removes uploaded assets by public ID", async () => {
  const calls = [];
  const cloudinary = {
    uploader: {
      destroy: async (...args) => {
        calls.push(args);
        return { result: "ok" };
      },
    },
  };
  const storage = createCloudinaryStorage(cloudinary, {});
  const error = await new Promise((resolve) => {
    storage._removeFile({}, { publicId: "domus_DEV/sample" }, resolve);
  });

  assert.equal(error, null);
  assert.deepEqual(calls, [["domus_DEV/sample", { resource_type: "image" }]]);
});
