import * as eventRepository from "./event.repository";
import type { EventInsert } from "./event.repository";

// Every state change writes one, in the same transaction as the change
export const record = (event: EventInsert) => eventRepository.insert(event);
