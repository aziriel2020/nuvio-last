package org.probe.poster;
import android.app.Activity;
import android.graphics.*;
import android.widget.*;
import android.os.*;
import android.util.Log;
import android.net.Uri;

import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public class PosterProbe extends Activity {
  static String root="https://141-145-215-202.nip.io";
  static long now(){return SystemClock.elapsedRealtime();}
  static void log(String x){Log.i("PosterProbe",x);}
  ExecutorService pool=Executors.newFixedThreadPool(4);
  GridLayout grid;
  public void onCreate(Bundle b){
    super.onCreate(b);
    grid=new GridLayout(this); grid.setColumnCount(2);setContentView(grid);
    new Thread(()->{
      log("API="+Build.VERSION.SDK_INT+" "+Build.MODEL);

      for(String region:"movies series-v2 fr us tr global series".split(" ")){
        try{probe(region);}catch(Exception e){log(region+" ERROR "+e);}
      }
      pool.shutdown();try{log("revision="+json("/_oracle/health").getString("gitSha"));}catch(Exception ignored){} log("PROBE_DONE");
    }).start();
  }
  byte[] get(String u) throws Exception{
    URL url=new URL(u);
    if(!url.getProtocol().equals("https"))throw new IOException("scheme");
    HttpURLConnection c=(HttpURLConnection)url.openConnection();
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
  String photo(JSONObject m){
    for(String key:new String[]{"landscapePoster","background","poster","_rawPosterUrl"}){
      String raw=m.optString(key);
      Uri uri=Uri.parse(raw);
      List<String> candidates=new ArrayList<>();
      if("141-145-215-202.nip.io".equals(uri.getHost())){
        for(String k:new String[]{"src","background","poster","fallback"})candidates.add(uri.getQueryParameter(k));
      }else candidates.add(raw);
      for(String value:candidates)if(value!=null&&value.matches("https://image[.]tmdb[.]org/t/p/(original|w[0-9]+|h[0-9]+)/[a-zA-Z0-9_-]+[.](jpg|jpeg|webp|png)"))
        return "https://image.tmdb.org/t/p/w780/"+Uri.parse(value).getLastPathSegment();
    }
    return null;
  }
  void render(String region,JSONArray metas,long t)throws Exception{
    String label=region+" TMDB";
    runOnUiThread(()->grid.removeAllViews());
    java.util.concurrent.atomic.AtomicInteger good=new java.util.concurrent.atomic.AtomicInteger();
    long start=now();List<Future<?>> tasks=new ArrayList<>();
    for(int i=0;i<Math.min(6,metas.length());i++){
      JSONObject m=metas.getJSONObject(i);
      String u=photo(m);
      if(u==null){log(label+" no TMDB id="+m.optString("id"));continue;}
      
      tasks.add(pool.submit(()->{
        try{
          long a=now();byte[] bytes=get(u);long b=now();
          Bitmap pic=Bitmap.createBitmap(480,270,Bitmap.Config.ARGB_8888);
          Canvas canvas=new Canvas(pic);
          {
            Bitmap src=BitmapFactory.decodeByteArray(bytes,0,bytes.length);
            if(src==null)throw new IOException("bitmap");
            canvas.drawBitmap(src,null,new Rect(0,0,480,270),null);
          }
          Paint ink=new Paint(Paint.ANTI_ALIAS_FLAG);
          ink.setShader(new LinearGradient(0,0,0,270,new int[]{0x21071525,0x30071525,0xfc041a3e},new float[]{0,.43f,1},Shader.TileMode.CLAMP));
          canvas.drawRect(0,0,480,270,ink);ink.setShader(null);ink.setColor(Color.WHITE);ink.setTextSize(25);
          canvas.drawText(m.optString("name"),22,183,ink);ink.setTextSize(18);canvas.drawText(m.optString("releaseInfo"),22,225,ink);
          long d=now();CountDownLatch shown=new CountDownLatch(1);
          runOnUiThread(()->{
            ImageView view=new ImageView(this);view.setImageBitmap(pic);grid.addView(view,480,270);
            view.postOnAnimation(()->view.postOnAnimation(shown::countDown));
          });
          boolean ok=shown.await(3,TimeUnit.SECONDS);
          if(ok)good.incrementAndGet();
          log(label+" "+Uri.parse(u).getHost()+" bytes="+bytes.length+" net="+(b-a)+" decode="+(d-b)+" frame="+(now()-start)+" ok="+ok);
        }catch(Exception e){log(label+" failed "+e.getClass().getSimpleName()+" "+Uri.parse(u).getHost()+" id="+m.optString("id"));}
      }));
    }
    for(Future<?> f:tasks)f.get();
    long elapsed=now()-start;
    log(label+" batchMs="+elapsed+" totalMs="+(now()-t)+" pass="+(good.get()==6 && elapsed<500)+" count="+good.get());
  }
}
