import { auth } from "@/lib/firebase";
type Chat = { id: string; trainerId: string; clientId: string; clientName?: string; lastMessage?: string; updatedAt?: string | null; unreadForTrainer?: boolean; unreadForClient?: boolean };
async function request(url: string, method: "GET" | "POST", body?: object): Promise<any> {
  const user = auth.currentUser;
  if (!user) throw new Error("Prijava je potrebna.");
  const token = await user.getIdToken();
  const response = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), cache: "no-store" });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error || "Razgovor nije dostupan.");
  return result;
}
function poll<T>(
  loader: () => Promise<T | undefined>,
  callback: (items: T) => void,
  intervalMs = 120000
): () => void {
  let stopped = false, busy = false;
  async function refresh() {
    if (stopped || busy) return;
    if (document.visibilityState === "hidden" || !navigator.onLine) return;
    busy = true;
    try {
      const result = await loader();
      if (!stopped && result !== undefined) callback(result);
    }
    catch (error) { if (!stopped) console.error("Chat dohvat:", error); }
    finally { busy = false; }
  }
  void refresh();
  const interval = setInterval(() => void refresh(), intervalMs);
  const refreshOnReturn = () => void refresh();
  window.addEventListener("mj-chat-changed", refreshOnReturn);
  window.addEventListener("focus", refreshOnReturn);
  window.addEventListener("online", refreshOnReturn);
  document.addEventListener("visibilitychange", refreshOnReturn);
  return () => {
    stopped = true;
    clearInterval(interval);
    window.removeEventListener("mj-chat-changed", refreshOnReturn);
    window.removeEventListener("focus", refreshOnReturn);
    window.removeEventListener("online", refreshOnReturn);
    document.removeEventListener("visibilitychange", refreshOnReturn);
  };
}
function changed() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("mj-chat-changed"));
}
export async function getOrCreateChat(trainerId: string, clientId: string): Promise<string> {
  const result = await request("/api/chat/session", "POST", { trainerId, clientId });
  if (typeof result.chatId !== "string") throw new Error("Neispravan razgovor.");
  changed();
  return result.chatId;
}
export async function sendMessage(chatId: string, senderId: string, text: string): Promise<void> {
  if (auth.currentUser?.uid !== senderId) throw new Error("Prijava nije valjana.");
  await request(`/api/chat/${encodeURIComponent(chatId)}`, "POST", { action: "send", text });
  changed();
}
async function loadMessages(chatId: string, revision = "") {
  const path = `/api/chat/${encodeURIComponent(chatId)}`;
  const result = await request(revision ? `${path}?revision=${encodeURIComponent(revision)}` : path, "GET");
  if (revision && result?.unchanged === true) return undefined;
  if (!Array.isArray(result?.messages)) throw new Error("Neispravan odgovor za poruke.");
  // Firestore Timestamp compatibility for the existing ChatMessages component.
  const messages = result.messages.map((message: any) => {
    if (typeof message.createdAt !== "string") return message;
    const parsed = new Date(message.createdAt);
    if (!Number.isFinite(parsed.getTime())) return { ...message, createdAt: null };
    const seconds = Math.floor(parsed.getTime() / 1000);
    return { ...message, createdAt: {
      seconds, nanoseconds: parsed.getMilliseconds() * 1000000,
      toDate: () => new Date(parsed.getTime()),
      toMillis: () => parsed.getTime(),
    } };
  });
  return { messages, revision: typeof result.revision === "string" ? result.revision : "" };
}
export async function getMessages(chatId: string): Promise<any[]> {
  return (await loadMessages(chatId))?.messages ?? [];
}
export function listenMessages(chatId: string, callback: (messages: any[]) => void) {
  let revision = "";
  return poll(async () => {
    const result = await loadMessages(chatId, revision);
    if (!result) return undefined;
    revision = result.revision;
    return result.messages;
  }, callback, 10000);
}
async function myChats(): Promise<Chat[]> {
  const result = await request("/api/chat/list", "GET");
  if (!Array.isArray(result.chats)) throw new Error("Neispravan popis razgovora.");
  return result.chats;
}
export async function getTrainerChats(trainerId: string) {
  if (auth.currentUser?.uid !== trainerId) throw new Error("Pristup nije dopušten.");
  return (await myChats()).filter((chat) => chat.trainerId === trainerId);
}
export function listenTrainerChats(trainerId: string, callback: (chats: Chat[]) => void) {
  return poll(() => getTrainerChats(trainerId), callback);
}
export function listenClientChats(clientId: string, callback: (chats: Chat[]) => void) {
  return poll(async () => {
    if (auth.currentUser?.uid !== clientId) throw new Error("Pristup nije dopušten.");
    return (await myChats()).filter((chat) => chat.clientId === clientId);
  }, callback);
}
export async function markChatRead(chatId: string, userType: "trainer" | "client"): Promise<void> {
  if (userType !== "trainer" && userType !== "client") throw new Error("Neispravan tip korisnika.");
  await request(`/api/chat/${encodeURIComponent(chatId)}`, "POST", { action: "read" });
  changed();
}
