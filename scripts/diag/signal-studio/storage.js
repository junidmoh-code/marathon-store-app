const log = (e) => (window.__log = window.__log || []).push(e);
const info = (b) => ({ size: b?.size ?? b?.length ?? null, type: b?.type || null });
export const getStorage = () => ({});
export const ref = (_s, p) => ({ fullPath: String(p || ""), toString: () => String(p || "") });
export const getDownloadURL = async (r) => { log({ k: "downloadURL", path: r.fullPath }); return "/icons/icon-192.png"; }; export const uploadBytes = async (r, b) => { log({ k: "upload", path: r.fullPath, value: info(b) }); return { ref: r }; };
export const uploadBytesResumable = (r, b) => (log({ k: "upload", path: r.fullPath, value: info(b) }), { snapshot: { ref: r }, on(_e, p, _x, done) { setTimeout(() => { p?.({ bytesTransferred: 1, totalBytes: 1 }); done?.(); }, 200); }, then: (f) => Promise.resolve({ ref: r }).then(f) });
export const deleteObject = async (r) => { log({ k: "deleteObject", path: r.fullPath }); }; export const getMetadata = async () => ({}); export const getBlob = async () => new Blob();
