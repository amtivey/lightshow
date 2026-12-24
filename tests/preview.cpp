// Offline audio-to-video integration test. The only input is this synthesized
// score. A separate process encodes the frames, never the desktop or speakers.
#include "graphics.h"
#include <cstdio>
#include <random>
#include <numbers>
using namespace luma;

namespace {
constexpr int rate = 48000, fps = 60, seconds = 16;
constexpr float tau = 2 * std::numbers::pi_v<float>;
using Stereo = std::array<float, 2>;

float pitch(int midi) { return 440.f * exp2f((midi-69)/12.f); }
float synth(float cycles) { return sinf(tau*cycles); }
std::vector<Stereo> score() {
    std::vector<Stereo> song(seconds*rate);
    constexpr int chords[][5] = {
        {38,57,60,65,76}, {34,53,57,60,74}, {41,57,60,64,72}, {36,55,62,64,72},
        {38,60,65,69,76}, {34,57,60,65,74}, {41,60,64,69,72}, {36,55,60,64,74}
    };
    constexpr int melody[]{1,3,2,4,3,2,4,3};
    std::mt19937 seed(52);
    std::uniform_real_distribution<float> noise(-1,1);
    float prev = 0;
    for (int i = 0; i < seconds*rate; ++i) {
        float time = float(i)/rate;
        auto& notes = chords[i/(2*rate)];
        float bar = fmodf(time,2), beat = fmodf(time,.5f), step = fmodf(time,.25f);
        float n = noise(seed);
        float kick = .78f * synth(49*beat + 2.5f*(1-expf(-65*beat))) * expf(-13*beat);
        float snare = fmodf(time,1) < .5f ? 0.f :
            (.23f*n + .24f*synth(187*beat)*expf(-25*beat))*expf(-20*beat);
        float hat = .09f*(n-prev)*expf(-65*step) * (beat>.22f ? 1.f : .4f);
        prev = n;
        float bass = .24f*synth(pitch(notes[0])*bar)*sinf(6.283185f*beat);
        float pluck = pitch(notes[melody[int(bar*4)]])*step;
        float lead = (.13f*synth(pluck)+.035f*synth(2*pluck)+.027f*synth(3*pluck))
                   * expf(-14*step) * (1-expf(-900*step));
        float pad = 0;
        for (int j = 1; j <= 4; ++j)
            pad += .042f*(synth(pitch(notes[j])*bar)+.53f*synth(pitch(notes[j])*bar*1.003f));
        pad *= 1-expf(-8*bar);
        pad *= 1-expf(-14*(2-bar));
        // Leave space for the bass to return on the downbeat at eight seconds.
        float gain = 1;
        if (time>=2 && time<8) {
            kick=bass=0;
            snare*=.35f;
            gain=.18f+.82f*std::clamp((time-5)/3,0.f,1.f);
        }
        for (int ch = 0; ch < 2; ++ch) {
            int delay = ch ? 18000 : 9000;
            float echo = i >= delay ? song[i-delay][1-ch] * .14f : 0.f;
            float music = bass + pad + lead*(.86f+.24f*cosf(3*bar+3*ch));
            song[i][ch] = .85f*tanhf(kick+snare+hat+echo+music*(1-expf(-18*beat)))
                        * gain*std::clamp((seconds-time)/2,0.f,1.f);
        }
    }
    return song;
}

int preview() {
    auto samples = score();
    FILE* output = nullptr;
    if (fopen_s(&output,"build\\score.f32","wb")) return 1;
    fwrite(samples.data(),sizeof(Stereo),samples.size(),output);
    fclose(output);
    Graphics gfx(nullptr);
    gfx.resize(1280,720);
    Analyzer analyzer(rate);
    Show show;
    // Showcase the new geometry without folding it into a kaleidoscope.
    show.mirror.select(mirrorCount-1,true);
    show.change(4,true);
    show.sceneBag.bag = {15,6,5};
    auto ffmpeg = _popen("ffmpeg -v error -y -f rawvideo -pixel_format bgra -video_size 1280x720 "
        "-framerate 60 -i - -f f32le -ar 48000 -ac 2 -i build\\score.f32 "
        "-c:v libx264 -threads 6 -preset veryfast -crf 19 -maxrate 18M -bufsize 36M -pix_fmt yuv420p "
        "-c:a aac -b:a 192k -movflags +faststart build\\Preview.mp4", "wb");
    if (!ffmpeg) return 1;
    int synced = 0, changes = 0;
    float quiet=0, drop=0, quietDancers=0, returnDancers=0;
    for (int frame = 0; frame < fps*seconds; ++frame) {
        for (int i = frame*rate/fps; i < (frame+1)*rate/fps; ++i)
            analyzer.push(samples[i][0],samples[i][1]);
        int previousScene = show.scene;
        show.advance(analyzer.signal(),1.f/fps);
        if (previousScene != show.scene) {
            printf("%.2fs: scene %d, palette %d, fade %.2fs\n",frame/double(fps),show.scene,show.palette,show.duration);
            ++changes;
        }
        if (frame==4*fps) quiet=show.dynamics.intensity;
        if (frame>=3*fps && frame<6*fps) quietDancers=std::max(quietDancers,show.danceOpacity());
        if (frame>=8*fps && frame<10*fps) returnDancers=std::max(returnDancers,show.danceOpacity());
        if (frame>=8*fps && frame<8*fps+10) drop=std::max(drop,show.dynamics.burst);
        if ((frame<2*fps || frame>=8*fps) && frame % (fps/2) == 2 && show.signal.kick > .5f) ++synced;
        gfx.render(show);
        gfx.readPixels([ffmpeg](BYTE* data, UINT pitch, UINT width, UINT height) {
            for (UINT y = 0; y < height; ++y) fwrite(data+pitch*y, 4, width, ffmpeg);
        });
    }
    int rc = _pclose(ffmpeg);
    printf("Detected %llu onsets. %d of 20 kicks drove a visual pulse within 50 ms.\n",
           show.signal.beats, synced);
    printf("Quiet intensity %.3f, bass burst %.3f\n",quiet,drop);
    printf("Dancer opacity during breakdown %.2f, after drop %.2f\n",quietDancers,returnDancers);
    return rc || synced < 18 || changes < 2 || quiet>.25f || drop<.65f || quietDancers>0 || returnDancers<.9f;
}
}
int main() {
    CoInitializeEx(nullptr,COINIT_MULTITHREADED);
    int result = preview();
    CoUninitialize();
    return result;
}
