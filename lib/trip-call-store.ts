import { rcmd } from "@/lib/traveler-identity";
import { transitionCall, type CallAction, type CallRecord } from "./trip-call-policy";

const CAS = "local old=redis.call('GET',KEYS[1]); if (old or '')~=ARGV[1] then return 0 end; redis.call('SET',KEYS[1],ARGV[2],'PX',tonumber(ARGV[3])); return 1";
type Read = (args: (string | number)[]) => Promise<unknown>;
export async function runTripCall(group: string, member: string, action: CallAction, id: string, cmd: Read = rcmd,
    currentTime: () => number = Date.now, createId: () => string = () => crypto.randomUUID()) {
  const key = "white-glove:call:" + group;
  const newId = action === "start" ? createId() : "";
  for (let attempt = 0; attempt < 4; attempt++) {
    const raw = await cmd(["GET", key]) as string | null;
    const now = currentTime();
    const result = transitionCall(raw ? JSON.parse(raw) as CallRecord : null, member, action, id, now, newId);
    if (!result.write) return result;
    const swapped = await cmd(["EVAL", CAS, 1, key, raw ?? "", JSON.stringify(result.write), Math.max(1, result.write.expiresAt - now)]);
    if (Number(swapped) === 1) return result;
  }
  return { call: null, conflict: true } as ReturnType<typeof transitionCall>;
}
