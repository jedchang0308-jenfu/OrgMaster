import { AsyncLocalStorage } from 'node:async_hooks'

// Trusted in-process context only. No HTTP header can select a billing lane.
const external = new AsyncLocalStorage<boolean>()
export const withExternalToolModelBudget = <T>(run:()=>T):T => external.run(true,run)
export const usesExternalToolModelBudget = () => external.getStore() === true
