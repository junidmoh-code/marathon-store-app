export const getStorage = () => ({});
export const ref = (_s, p) => ({ fullPath: String(p || ""), toString: () => String(p || "") });
export const getDownloadURL = async () => "/icons/icon-192.png"; export const uploadBytes = async (r) => ({ ref: r });
export const uploadBytesResumable = (r) => ({ snapshot: { ref: r }, on(_e, p, _x, done) { setTimeout(() => { p?.({ bytesTransferred: 1, totalBytes: 1 }); done?.(); }, 200); }, then: (f) => Promise.resolve({ ref: r }).then(f) });
export const deleteObject = async () => {}; export const getMetadata = async () => ({}); export const getBlob = async () => new Blob();
