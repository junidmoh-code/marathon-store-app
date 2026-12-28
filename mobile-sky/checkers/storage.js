// Photos the checker takes stay in this page's memory and show again from there; they go nowhere.
const kept = new Map();
const keep = async (r, b) => { const old = kept.get(r.fullPath); if (old) URL.revokeObjectURL(old.url); const blob = b instanceof Blob ? b : new Blob([b]); kept.set(r.fullPath, { blob, url: URL.createObjectURL(blob) }); return { ref: r, metadata: {} }; };
export const getStorage = () => ({});
export const ref = (_s, p) => ({ fullPath: String(p || ""), name: String(p || "").split("/").pop(), toString: () => String(p || "") });
export const uploadBytes = keep;
export const uploadBytesResumable = (r, b) => {
  const done = keep(r, b), snapshot = { ref: r, bytesTransferred: 1, totalBytes: 1 };
  return { snapshot, on(_e, p, fail, ok) { done.then(() => { p?.(snapshot); ok?.(); }, fail); }, then: done.then.bind(done), catch: done.catch.bind(done), cancel() {} };
};
export const getDownloadURL = async (r) => kept.get(r.fullPath)?.url || "/icons/icon-192-sky.png";
export const getBlob = async (r) => kept.get(r.fullPath)?.blob || new Blob();
export const getMetadata = async () => ({});
export const deleteObject = async (r) => { kept.delete(r.fullPath); };
