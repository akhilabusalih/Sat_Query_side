import {createContext} from 'react'

/** A mounted extension can contribute an evidence card without replacing messages. */
export const Workspace = createContext<{
  slot:HTMLElement|null
  mapOnly:boolean
  cite?:(reference:string)=>void
}>({slot:null,mapOnly:false})
