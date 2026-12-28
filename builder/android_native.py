from pathlib import Path
from shutil import copyfile
import sys
app=Path(sys.argv[1])/'app'
root=app/'src/main/java/com/nuvio/tv'
def patch(path,old,new):
    path=root/path if isinstance(path,str) else path
    s=path.read_text()
    if s.count(old)!=1: raise ValueError((path,old))
    path.write_text(s.replace(old,new))
copyfile(Path(__file__).with_name('NativeArtwork.kt'),root/'ui/components/NativeArtwork.kt')
patch('domain/model/MetaPreview.kt','    val mdbListRatingOrder:', '''    val nativeCard: Boolean = false,
    val nativeProvider: String? = null,
    val nativeRelease: String? = null,
    val nativeScore: String? = null,
    val mdbListRatingOrder:''')
patch('data/remote/dto/CatalogResponseDto.kt','    @Json(name = "trailerStreams")','''    @Json(name = "streamingProviders") val nativeProviders: Any? = null,
    @Json(name = "originalReleaseDate") val nativeDate: Any? = null,
    @Json(name = "tmdbRating") val nativeRating: Any? = null,
    @Json(name = "trailerStreams")''')
patch('data/mapper/CatalogMapper.kt','import com.nuvio.tv.domain.model.ContentType','import com.nuvio.tv.ui.components.nativeArtwork\nimport com.nuvio.tv.domain.model.ContentType')
patch('data/mapper/CatalogMapper.kt','        sourceAddonBaseUrl = sourceAddonBaseUrl\n    )','''        nativeProvider = (nativeProviders as? List<*>)?.singleOrNull() as? String,
        nativeRelease = nativeDate as? String,
        nativeScore = nativeRating?.toString()?.toFloatOrNull()?.takeIf { it > 0 && it <= 10 }?.toString(),
        sourceAddonBaseUrl = sourceAddonBaseUrl
    ).nativeArtwork()''')
patch('core/poster/CustomPosterOverlay.kt','): MetaPreview {\n    if (pattern.isBlank())','): MetaPreview {\n    if (nativeCard || pattern.isBlank())')
grid='ui/components/GridContentCard.kt'
patch(grid,'if (showLandscapeClearlogo) {','if (item.nativeCard) { NativeArtwork(item) } else if (showLandscapeClearlogo) {')
patch(grid,'.crossfade(imageCrossfade)', '.crossfade(imageCrossfade && !item.nativeCard)')
home='ui/components/ContentCard.kt'
patch(home,'if (showLandscapeLogoOverlay && logoModel != null) {','if (item.nativeCard && !trailerFirstFrameRendered) { NativeArtwork(item) } else if (showLandscapeLogoOverlay && logoModel != null) {')
patch(home,'if (isBackdropExpanded && !globalLandscape && !(useLandscapeAsExpanded','if (!item.nativeCard && isBackdropExpanded && !globalLandscape && !(useLandscapeAsExpanded')
patch(home,'.data(imageUrl)\n                .crossfade(true)', '.data(imageUrl)\n                .crossfade(!item.nativeCard)')
gradle=app/'build.gradle.kts'
patch(gradle,'''        debug {
            signingConfig = signingConfigs.getByName("release")
            isDebuggable = parseBooleanProperty(providers.gradleProperty("debuggable").orNull)''','''        debug {
            signingConfig = signingConfigs.getByName("debug")
            applicationIdSuffix = ".nativeart"
            isDebuggable = true''')
patch(gradle,'buildConfigField("boolean", "FEATURE_IN_APP_UPDATES_ENABLED", "true")','buildConfigField("boolean", "FEATURE_IN_APP_UPDATES_ENABLED", "false")')
