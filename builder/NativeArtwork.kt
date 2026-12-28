package com.nuvio.tv.ui.components

import android.net.Uri
import android.graphics.Paint
import android.graphics.LinearGradient
import android.graphics.Shader
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.layout.ContentScale
import coil3.compose.AsyncImage
import com.nuvio.tv.domain.model.*

private const val host = "141-145-215-202.nip.io"
private val tmdb = Regex("""https://image\.tmdb\.org/t/p/(?:original|w[0-9]+|h[0-9]+)/([a-zA-Z0-9_-]+\.(?:jpg|png|webp|jpeg))""")

private fun direct(raw: String?, width: Int): String? {
    val input = raw ?: return null
    val uri = Uri.parse(input)
    val candidates = if (uri.isHierarchical && uri.host == host && uri.scheme == "https")
        listOf("src","background","poster","fallback").mapNotNull { uri.getQueryParameter(it) }
    else listOf(input)
    return candidates.firstNotNullOfOrNull { tmdb.matchEntire(it)?.groupValues?.get(1) }
        ?.let { "https://image.tmdb.org/t/p/w$width/$it" }
}

internal fun MetaPreview.nativeArtwork(): MetaPreview {
    val base = sourceAddonBaseUrl?.let { Uri.parse(it) } ?: return this
    if (base.host != host || base.pathSegments.firstOrNull() !in setOf("movies","series","series-v2","fr","us","tr","global")) return this
    if (type != ContentType.MOVIE && type != ContentType.SERIES) return this
    val wide = listOf(landscapePoster,background,poster,rawPosterUrl).firstNotNullOfOrNull { direct(it,780) }
    val fallback = direct(rawPosterUrl,500) ?: direct(poster,500)
    return copy(nativeCard=true, poster=wide, background=wide, landscapePoster=wide,
        rawPosterUrl=fallback, posterShape=PosterShape.LANDSCAPE, logo=direct(logo,500))
}

@Composable
internal fun NativeArtwork(item: MetaPreview) {
    var hasLogo by remember(item.logo) { mutableStateOf(false) }
    val ink = remember { Paint(Paint.ANTI_ALIAS_FLAG).apply { isFakeBoldText=true } }
    val shade = remember { LinearGradient(0f,0f,0f,900f,
        intArrayOf(0x21071525,0x30071525,0xfc041a3e.toInt()),floatArrayOf(0f,.43f,1f),Shader.TileMode.CLAMP) }
    val movie = item.type == ContentType.MOVIE
    val date = item.nativeRelease?.take(10) ?: item.released?.take(10)
    val pretty = date?.takeIf { it.matches(Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}")) }?.split("-")?.reversed()?.joinToString("/")
    Box(Modifier.fillMaxSize()) {
        Canvas(Modifier.fillMaxSize()) {
            val c = drawContext.canvas.nativeCanvas
            c.save()
            c.scale(size.width/1600f,size.height/900f)
            ink.shader=shade
            ink.alpha=255
            c.drawRect(0f,0f,1600f,900f,ink)
            ink.shader=null
            fun label(s:String, x:Float, y:Float, px:Float, width:Float, color:Int=-1, center:Boolean=false) {
                if(s.isBlank()) return
                ink.textAlign=if(center) Paint.Align.CENTER else Paint.Align.LEFT
                ink.color=color
                ink.textSize=px
                ink.textSize=px*minOf(1f,width/ink.measureText(s))
                c.drawText(s,x,y,ink)
            }
            val provider=item.nativeProvider?.uppercase()?.take(24)
            var left=1347f
            if(!provider.isNullOrBlank()) {
                val w=(provider.length*27f+70f).coerceIn(210f,450f)
                ink.color=0xff38bdf8.toInt()
                c.drawRoundRect(1540f-w,42f,1540f,164f,23f,23f,ink)
                ink.color=0xff03112a.toInt()
                c.drawRoundRect(1545f-w,47f,1535f,159f,19f,19f,ink)
                label(provider,1540f-w/2,123f,57f,w-26f,center=true)
                left-=w+16f
            }
            ink.color=0xff0788c5.toInt()
            c.drawRoundRect(left,42f,left+193f,164f,23f,23f,ink)
            label(if(movie)"FILM" else "SÉRIE",left+96.5f,123f,62f,174f,center=true)
            if(!hasLogo) label(item.name,74f,613f,136f,1450f)
            val fields=listOfNotNull(pretty?.takeLast(4),item.nativeScore?.let { "★ TMDB $it/10" },
                item.seasonCount?.takeIf { !movie && it>0 }?.let { "$it SAISON"+if(it>1)"S" else "" })
            label(fields.joinToString("  •  "),78f,715f,if(movie)80f else 69f,1450f)
            val info=item.releaseInfo?.takeIf { !movie && it.contains("pisode",true) }
            label(info ?: item.genres.take(3).joinToString("  •  "),78f,798f,if(movie)75f else 64f,1450f,0xffe7f1ff.toInt())
            if(pretty!=null) label((if(movie && item.nativeRelease!=null)"SORTIE : " else if(movie)"DATE : " else "DIFFUSION : ")+pretty,
                78f,873f,if(movie)77f else 65f,1450f,0xff8edfff.toInt())
            c.restore()
        }
        if(item.logo!=null) BoxWithConstraints(Modifier.fillMaxSize()) {
            AsyncImage(model=item.logo,contentDescription=null,contentScale=ContentScale.Fit,
                alignment=Alignment.CenterStart,onSuccess={hasLogo=true},onError={hasLogo=false},
                modifier=Modifier.offset(maxWidth*.045f,maxHeight*.373f).size(maxWidth*.5625f,maxHeight*.313f))
        }
    }
}
