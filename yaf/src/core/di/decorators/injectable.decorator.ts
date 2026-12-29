import { Constructor } from "../../types";

/**
 * Marks a service class as injectable so the YAFFA compiler emits constructor dependency metadata.
 */
export function Injectable() {
  return function (_target: Constructor) {};
}