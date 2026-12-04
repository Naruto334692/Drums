import AsyncStorage from '@react-native-async-storage/async-storage';
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {AppState,Modal,Pressable,ScrollView,Switch,View} from 'react-native';
import {Btn,T} from '../components/ui';
import {useTheme} from './theme';
import {deleteManagedCacheFiles,scanManagedCache,type CacheInventory,type CacheDeletionResult} from './cacheStorage';
import {formatCacheBytes,type CacheCategoryId} from './cachePolicy';

const ENABLED_KEY='music-master.cache-review.enabled';
const PENDING_KEY='music-master.cache-review.pending';
interface Api{enabled:boolean;setEnabled:(value:boolean)=>void;openReview:()=>void;}
const Context=createContext<Api|null>(null);
type Step='review'|'confirm'|'done';

function blank():CacheInventory{return{scannedAt:0,categories:[],totalFiles:0,totalBytes:0};}

export function CacheCleanupProvider({children}:{children:ReactNode}){
  const c=useTheme();
  const [enabled,setEnabledState]=useState(true);
  const [visible,setVisible]=useState(false);
  const [step,setStep]=useState<Step>('review');
  const [inventory,setInventory]=useState<CacheInventory>(blank());
  const [selected,setSelected]=useState<Set<CacheCategoryId>>(()=>new Set());
  const [result,setResult]=useState<CacheDeletionResult|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const enabledRef=useRef(true);
  const readyRef=useRef(false);
  const scanningRef=useRef(false);

  const present=useCallback(async()=>{
    if(scanningRef.current)return;
    scanningRef.current=true;
    setError('');
    try{
      const data=scanManagedCache();
      setInventory(data);
      setSelected(new Set(data.categories.filter(cat=>cat.files.length>0).map(cat=>cat.id)));
      setResult(null);
      setStep('review');
      setVisible(true);
    }catch(e){
      setError(e instanceof Error?e.message:'Не удалось прочитать список кэша.');
      setInventory(blank());
      setStep('review');
      setVisible(true);
    }finally{scanningRef.current=false;}
  },[]);

  const setEnabled=useCallback((value:boolean)=>{
    enabledRef.current=value;
    setEnabledState(value);
    void AsyncStorage.setItem(ENABLED_KEY,value?'1':'0').catch(()=>undefined);
    if(!value)void AsyncStorage.removeItem(PENDING_KEY).catch(()=>undefined);
  },[]);
  const openReview=useCallback(()=>{void present();},[present]);

  useEffect(()=>{
    let alive=true;
    const checkPending=async()=>{
      if(!readyRef.current||!enabledRef.current)return;
      try{
        const pending=await AsyncStorage.getItem(PENDING_KEY);
        if(pending==='1'&&enabledRef.current){
          await AsyncStorage.removeItem(PENDING_KEY);
          if(alive)await present();
        }
      }catch{/* read errors never trigger deletion */}
    };
    const sub=AppState.addEventListener('change',state=>{
      if(state==='background'&&readyRef.current&&enabledRef.current){
        void AsyncStorage.setItem(PENDING_KEY,'1').catch(()=>undefined);
      }else if(state==='active'){
        void checkPending();
      }
    });
    const load=async()=>{
      try{
        const [pref,pending]=await Promise.all([
          AsyncStorage.getItem(ENABLED_KEY),AsyncStorage.getItem(PENDING_KEY)
        ]);
        if(!alive)return;
        const isEnabled=pref!=='0';
        enabledRef.current=isEnabled;
        setEnabledState(isEnabled);
        readyRef.current=true;
        if(pending==='1'&&isEnabled){
          await AsyncStorage.removeItem(PENDING_KEY);
          if(alive)await present();
        }
      }catch{readyRef.current=true;}
    };
    void load();
    return()=>{alive=false;sub.remove();};
  },[present]);

  const selectedCategories=inventory.categories.filter(cat=>selected.has(cat.id)&&cat.files.length>0);
  const selectedCount=selectedCategories.reduce((sum,cat)=>sum+cat.files.length,0);
  const selectedBytes=selectedCategories.reduce((sum,cat)=>sum+cat.totalBytes,0);
  const toggle=(id:CacheCategoryId,value:boolean)=>{
    setSelected(previous=>{
      const next=new Set(previous);
      if(value)next.add(id);else next.delete(id);
      return next;
    });
  };
  const close=()=>{if(!busy)setVisible(false);};
  const confirm=()=>{
    if(busy||step!=='confirm')return;
    setBusy(true);
    try{
      const files=selectedCategories.flatMap(cat=>cat.files);
      const deleted=deleteManagedCacheFiles(files);
      setResult(deleted);
      setInventory(scanManagedCache());
      setStep('done');
    }catch(e){setError(e instanceof Error?e.message:'Не удалось завершить очистку.');setStep('review');}
    finally{setBusy(false);}
  };

  return <Context.Provider value={{enabled,setEnabled,openReview}}>
    {children}
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <View style={{flex:1,justifyContent:'flex-end',backgroundColor:'rgba(0,0,0,0.72)'}}>
        <View style={{backgroundColor:c.surface,borderTopLeftRadius:18,borderTopRightRadius:18,padding:16,gap:12,maxHeight:'90%',borderWidth:1,borderColor:c.line}}>
          <T v="eyebrow">MUSIC MASTER AI · ПАМЯТЬ УСТРОЙСТВА</T>
          {step==='review'?<>
            <T v="h2">Проверка кэша</T>
            <T v="small" muted>Ни один файл не удаляется автоматически. Проверь содержимое и отметь категории для очистки.</T>
            {inventory.totalFiles===0?
              <View style={{padding:12,borderWidth:1,borderColor:c.line,borderRadius:9,gap:5}}>
                <T v="h3">Управляемого кэша нет</T>
                <T v="small" muted>Временных файлов MUSIC MASTER AI для очистки сейчас не найдено.</T>
              </View>:
              <ScrollView style={{maxHeight:420}} contentContainerStyle={{gap:9}}>
                <T v="small" muted>{inventory.totalFiles+' файл(ов) · '+formatCacheBytes(inventory.totalBytes)+' · выбрано '+selectedCount}</T>
                {inventory.categories.map(cat=><View key={cat.id} style={{borderWidth:1,borderColor:c.line,borderRadius:10,padding:11,gap:7}}>
                  <View style={{flexDirection:'row',alignItems:'center',gap:10}}>
                    <View style={{flex:1,gap:3}}>
                      <T v="h3">{cat.title}</T>
                      <T v="small" muted>{cat.files.length+' файл(ов) · '+formatCacheBytes(cat.totalBytes)}</T>
                    </View>
                    <Switch value={selected.has(cat.id)} onValueChange={v=>toggle(cat.id,v)}
                      disabled={cat.files.length===0} trackColor={{false:c.line,true:c.accent}}
                      thumbColor={selected.has(cat.id)?c.onInk:c.muted}
                      accessibilityLabel={'Очистить '+cat.title}/>
                  </View>
                  <T v="small" muted>{cat.description}</T>
                  {cat.files.slice(0,6).map(f=><T key={f.id} v="mono" muted>{f.relativePath+' · '+formatCacheBytes(f.sizeBytes)}</T>)}
                  {cat.files.length>6?<T v="small" muted>{'И ещё '+(cat.files.length-6)+' файл(ов).'}</T>:null}
                </View>)}
              </ScrollView>}
            {error?<T v="small" style={{color:c.danger}}>{error}</T>:null}
            <T v="small" muted>Не затрагиваются: проекты и записи в Documents, прогресс обучения, настройки, IndexedDB-проект студии и встроенные уроки.</T>
            <View style={{flexDirection:'row',gap:8}}>
              <Btn style={{flex:1}} label="Закрыть" onPress={close}/>
              <Btn style={{flex:1}} kind="ink" label="Проверить выбор" disabled={selectedCount===0} onPress={()=>setStep('confirm')}/>
            </View>
          </>:null}
          {step==='confirm'?<>
            <T v="h2">Подтверди удаление</T>
            <T v="small" muted>Будут удалены только перечисленные ниже файлы:</T>
            <ScrollView style={{maxHeight:390}} contentContainerStyle={{gap:8}}>
              {selectedCategories.map(cat=><View key={cat.id} style={{borderWidth:1,borderColor:c.line,borderRadius:9,padding:10,gap:4}}>
                <T v="h3">{cat.title}</T>
                <T v="small" muted>{cat.files.length+' файл(ов) · '+formatCacheBytes(cat.totalBytes)}</T>
                {cat.files.map(f=><T key={f.id} v="mono" muted>{f.relativePath}</T>)}
              </View>)}
            </ScrollView>
            <T v="h3">{selectedCount+' файл(ов) · '+formatCacheBytes(selectedBytes)}</T>
            <T v="small" muted>Сохранённые в Documents проекты и записи останутся на месте.</T>
            <View style={{flexDirection:'row',gap:8}}>
              <Btn style={{flex:1}} label="Назад" disabled={busy} onPress={()=>setStep('review')}/>
              <Btn style={{flex:1}} kind="ink" label={busy?'Удаляю…':'Удалить выбранное'} disabled={busy||selectedCount===0} onPress={confirm}/>
            </View>
          </>:null}
          {step==='done'?<>
            <T v="h2">Очистка завершена</T>
            <T>{(result?.removedFiles??0)+' файл(ов) удалено.'}</T>
            <T v="small" muted>{'Освобождено '+formatCacheBytes(result?.removedBytes??0)+'. Пропущено '+(result?.skippedFiles??0)+'.'}</T>
            <T v="small" muted>{'В управляемом кэше осталось '+inventory.totalFiles+' файл(ов) · '+formatCacheBytes(inventory.totalBytes)+'.'}</T>
            <Btn kind="ink" label="Готово" onPress={close}/>
          </>:null}
        </View>
      </View>
    </Modal>
  </Context.Provider>;
}

export function useCacheCleanup():Api{
  const value=useContext(Context);
  if(!value)throw new Error('useCacheCleanup must be used inside CacheCleanupProvider');
  return value;
}
