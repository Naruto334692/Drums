import AsyncStorage from '@react-native-async-storage/async-storage';
import {useCallback,useEffect,useState} from 'react';

export interface CourseProgress {
  ready:boolean;
  learned:Set<number>;
  toggle:(id:number)=>void;
  reset:()=>void;
}

export function useCourseProgress(courseKey:string):CourseProgress {
  const [learned,setLearned]=useState<Set<number>>(()=>new Set());
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    let alive=true;
    setReady(false);
    AsyncStorage.getItem('music-master.progress.'+courseKey).then(raw=>{
      if(!alive)return;
      try {
        const ids:unknown=raw?JSON.parse(raw):[];
        setLearned(new Set(Array.isArray(ids)
          ? ids.filter((id):id is number=>Number.isInteger(id)&&Number(id)>0)
          : []));
      } catch { setLearned(new Set()); }
      setReady(true);
    }).catch(()=>{if(alive){setLearned(new Set());setReady(true);}});
    return ()=>{alive=false;};
  },[courseKey]);
  useEffect(()=>{
    if(!ready)return;
    AsyncStorage.setItem('music-master.progress.'+courseKey,
      JSON.stringify([...learned].sort((a,b)=>a-b))).catch(()=>undefined);
  },[courseKey,learned,ready]);
  const toggle=useCallback((id:number)=>{
    if(!Number.isInteger(id)||id<1)return;
    setLearned(previous=>{
      const next=new Set(previous);
      if(next.has(id))next.delete(id);else next.add(id);
      return next;
    });
  },[]);
  const reset=useCallback(()=>setLearned(new Set()),[]);
  return {ready,learned,toggle,reset};
}
