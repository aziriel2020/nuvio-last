package org.probe.poster;

import android.graphics.*;

import android.os.*;

import android.net.Uri;

import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public class PosterProbe {
  static String root="https://141-145-215-202.nip.io";
  static long now(){return SystemClock.elapsedRealtime();}
  static void log(String x){System.out.println(x);}
  ExecutorService pool=Executors.newFixedThreadPool(6);
  public static void main(String[] args) throws Exception {
    new PosterProbe().run();
  }
  void checkRevision() throws Exception {
    String sha=json("/_oracle/health").getString("gitSha");
    log("revision="+sha);
    if(!sha.equals("243cbd3cb3addc205ba49807a94dc82347ef9736")) throw new IOException("Unexpected release");
  }
  void run() throws Exception {
      checkRevision();
      log("API="+Build.VERSION.SDK_INT+" "+Build.MODEL);

      for(String region:"movies series-v2 fr us tr global series".split(" ")){
        try{probe(region);}catch(Exception e){log(region+" ERROR "+e);}
      }
      pool.shutdown();checkRevision(); log("PROBE_DONE");

  }
  byte[] get(String u) throws Exception{
    URL url=new URL(u);
    if(!url.getProtocol().equals("https"))throw new IOException("scheme");
    HttpURLConnection c=(HttpURLConnection)url.openConnection();
    c.setInstanceFollowRedirects(false);c.setUseCaches(false);
    c.setConnectTimeout(6000); c.setReadTimeout(15000);
    try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
      byte[] buf=new byte[16384];int n;
      while((n=in.read(buf))!=-1){out.write(buf,0,n);if(out.size()>24000000)throw new IOException("size");}
      return out.toByteArray();
    }finally{c.disconnect();}
  }
  JSONObject json(String path)throws Exception{return new JSONObject(new String(get(root+path),"UTF-8"));}
  void probe(String region)throws Exception{
    long start=now();
    JSONArray list=json("/"+region+"/manifest.json").getJSONArray("catalogs");
    String month=new java.text.SimpleDateFormat("yyyy-MM",Locale.US).format(new Date());
    log(region+" manifestMs="+(now()-start)+" catalogs="+list.length()+" month="+month);
    List<JSONObject> options=new ArrayList<>();
    for(int i=0;i<list.length();i++){
      JSONObject o=list.getJSONObject(i);String id=o.getString("id");
      if(id.contains(month))options.add(o);
    }
    options.sort(Comparator.comparingInt(o->{String id=o.optString("id");return id.contains("all-all")?-3:id.contains("netflix")?-2:id.contains("anime")?-1:0;}));
    if(options.isEmpty()) for(int i=0;i<Math.min(3,list.length());i++)options.add(list.getJSONObject(i));
    for(int i=0;i<Math.min(3,options.size());i++){
      JSONObject o=options.get(i);
      String path="/"+region+"/catalog/"+o.getString("type")+"/"+Uri.encode(o.getString("id"))+".json";
      long t=now();JSONArray metas=json(path).getJSONArray("metas");
      log(path+" catalogMs="+(now()-t)+" count="+metas.length());
      if(metas.length()==0)continue;
      render(region,metas,t);
      return;
    }
  }
  void render(String region,JSONArray metas,long start) throws Exception {
    List<Future<Long>> tasks=new ArrayList<>();
    long begin=now();
    for(int i=0;i<Math.min(6,metas.length());i++){
      JSONObject m=metas.getJSONObject(i);
      String u=m.optString("poster","");
      if(!u.matches("https://image[.]tmdb[.]org/t/p/w780/[a-zA-Z0-9_-]+[.](jpg|jpeg|png|webp)")||m.has("landscapePoster")||!u.equals(m.optString("background"))){
        log(region+" missing native "+m.optString("id")); continue;
      }
      tasks.add(pool.submit(()->{
        byte[] bytes=get(u);
        long net=now()-begin;
        Bitmap bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.length);
        if(bitmap==null)throw new IOException("decode");
        bitmap.recycle();
        return net;
      }));
    }
    int count=0;long last=0;
    for(Future<Long> task:tasks)try{last=Math.max(last,task.get());count++;}catch(Exception e){log(region+" failed "+e);}
    long end=now();
    int lines=0,headers=0,logos=0;
    Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
    paint.setTextSize(30f);
    float budget=paint.measureText("Série  •  S26E08 • JEU 07 JANV • AMAZ…");
    int fit=0;
    for(int i=0;i<Math.min(6,metas.length());i++){
      JSONObject m=metas.getJSONObject(i);
      String info=m.optString("releaseInfo","");
      if(!info.isEmpty() && !m.optString("description","").isEmpty()) headers++;
      if(!m.optString("name","").contains("\n") && info.length()>0 && info.length()<=28) lines++;
      if(!info.isEmpty() && paint.measureText("Série  •  "+info)<=budget) fit++;
      if(!m.optString("logo","").isEmpty()) logos++;
    }
    log(region+" headers="+headers+" shortLabels="+lines+" estimatedFit="+fit+" logos="+logos);
    log(region+" count="+count+" netMs="+last+" batchMs="+(end-begin)+" totalMs="+(end-start)+" pass="+(count==6&&end-start<500));
  }
}
