const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4",
};

export const toBlob = (file: string, data: Uint8Array) =>
  new Blob([new Uint8Array(data)], { type: MIME[file.split(".").pop()!.toLowerCase()] ?? "application/octet-stream" });
