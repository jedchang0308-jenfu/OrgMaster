import {it,expect} from 'vitest'
import {handoffSchema} from './aiAppContract'
it('requires a positive safe numeric connection generation on the v1 wire',()=>{
  const generation=handoffSchema.shape.connectionGeneration
  for(const value of [1,Number.MAX_SAFE_INTEGER])expect(generation.safeParse(value).success).toBe(true)
  for(const value of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1,'1',null])expect(generation.safeParse(value).success).toBe(false)
})
