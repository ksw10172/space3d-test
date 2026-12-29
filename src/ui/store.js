// Finished rooms stay in this browser, including the scan file itself.
const request = action => new Promise((resolve, reject) => {
  action.onsuccess = () => resolve(action.result);
  action.onerror = () => reject(action.error);
});

async function open(mode) {
  const opening = indexedDB.open('room-scan-files', 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore('rooms', { keyPath: 'id' });
  const database = await request(opening);
  return database.transaction('rooms', mode).objectStore('rooms');
}

export const saveRoom = async room => request((await open('readwrite')).put(room));
export const loadRoom = async id => request((await open('readonly')).get(id));
export const deleteRoom = async id => request((await open('readwrite')).delete(id));
export const listRooms = async () => (await request((await open('readonly')).getAll()))
  .map(({ id, name, createdAt }) => ({ id, name, createdAt }))
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
