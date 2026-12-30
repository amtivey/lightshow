#include "show.h"
#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <wrl/client.h>
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <numbers>
#include <set>

using namespace luma;
using Microsoft::WRL::ComPtr;
using namespace std::chrono_literals;

static void testBands(int rate) {
    for (float f : {80.f, 800.f, 6000.f}) {
        Analyzer a(rate);
        for (int i = 0; i < rate; ++i) {
            float x = 0.012f * std::sin(2.f * std::numbers::pi_v<float> * f * i / rate);
            a.push(x, -x);
        }
        auto s = a.signal();
        assert(s.energy > .88f);
        assert((s.bass > .75f) == (f < 180));
        assert((s.mid > .75f) == (f >= 180 && f < 2400));
        assert((s.treble > .75f) == (f > 2400));
        assert(*std::max_element(s.spectrum.begin(), s.spectrum.end()) > .7f);
        assert(s.beats <= 2);
        for (int i = 0; i < rate; ++i) a.push(0, 0);
        assert(a.signal().energy < .005f);
    }
    // Auto-gain finds both pulse trains, but only the loud one may start a dance.
    for (float amplitude:{1.f,.04f}) {
        Analyzer pulse(rate);
        Show show;
        for (int i = 0; i < 4 * rate; ++i) {
            int n = i % (rate / 2);
            float x = amplitude * std::sin(6.2831853f * 68 * n / rate) * std::exp(-50.f * n / rate);
            pulse.push(x, x);
            if (n == rate / 25) assert(pulse.signal().kick > .55f);
            if ((i+1)%(rate/60)==0) show.advance(pulse.signal(),1.f/60);
        }
        assert(pulse.signal().beats == 8);
        assert((show.danceOpacity()>0)==(amplitude==1));
    }
    printf("%d Hz stereo, silence, spectral separation and 120 BPM passed\n", rate);
}

// Ask the default endpoint to play zeroes. No audible test signal, volume
// changes or files containing the user's audio are needed for this smoke test.
static HRESULT silentStream(ComPtr<IAudioClient>& client) {
    ComPtr<IMMDeviceEnumerator> e;
    ComPtr<IMMDevice> device;
    ComPtr<IAudioRenderClient> render;
    HRESULT hr = CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&e));
    if (SUCCEEDED(hr)) hr = e->GetDefaultAudioEndpoint(eRender, eConsole, &device);
    if (SUCCEEDED(hr)) hr = device->Activate(__uuidof(IAudioClient), CLSCTX_INPROC_SERVER, nullptr, &client);
    WAVEFORMATEX* format = nullptr;
    if (SUCCEEDED(hr)) hr = client->GetMixFormat(&format);
    if (SUCCEEDED(hr)) hr = client->Initialize(AUDCLNT_SHAREMODE_SHARED, 0, 2000000, 0, format, nullptr);
    CoTaskMemFree(format);
    if (SUCCEEDED(hr)) hr = client->GetService(IID_PPV_ARGS(&render));
    UINT32 count = 0;
    if (SUCCEEDED(hr)) hr = client->GetBufferSize(&count);
    BYTE* data = nullptr;
    if (SUCCEEDED(hr)) hr = render->GetBuffer(count, &data);
    if (SUCCEEDED(hr)) hr = render->ReleaseBuffer(count, AUDCLNT_BUFFERFLAGS_SILENT);
    if (SUCCEEDED(hr)) hr = client->Start();
    return hr;
}

static int testEndpoint() {
    auto outputs = Audio::devices();
    printf("%zu active render endpoint(s)\n", outputs.size());
    Audio audio;
    audio.select();
    for (int i = 0; i < 100 && audio.read().status == Status::connecting; ++i)
        std::this_thread::sleep_for(20ms);
    ComPtr<IAudioClient> client;
    HRESULT hr = silentStream(client);
    std::this_thread::sleep_for(350ms);
    auto state = audio.read();
    printf("Loopback HRESULT %08lx, silent output HRESULT %08lx, captured %llu frames\n",
           state.error, hr, state.frames);
    if (state.status != Status::listening || !state.frames) return 1;
    audio.select(L"nonexistent test endpoint");
    std::this_thread::sleep_for(250ms);
    assert(audio.read().status == Status::unavailable);
    audio.select();
    for (int i = 0; i < 100 && audio.read().status == Status::connecting; ++i)
        std::this_thread::sleep_for(20ms);
    assert(audio.read().status == Status::listening);
    puts("Endpoint recovery passed");
    audio.select(allOutputs.id);
    for (int i = 0; i < 100 && audio.read().status == Status::connecting; ++i)
        std::this_thread::sleep_for(20ms);
    assert(audio.read().status == Status::listening);
    client.Reset();
    if (FAILED(silentStream(client))) return 1;
    std::this_thread::sleep_for(350ms);
    printf("All outputs received %llu frames\n", audio.read().frames);
    assert(audio.read().frames > 0);
    return 0;
}

static void testTiming() {
    {
        Show show;
        Signal s{};
        assert(show.colorChoice==followMusic && show.palette==tidal);
        s.levels[2]=.002f;
        for (int i=0;i<350;++i) show.advance(s,.01f);
        assert(show.palette==midnight);
        s.levels[0]=.3f;
        for (int i=0;i<12;++i) show.advance(s,.01f);
        assert(show.palette==ember && show.colorDuration==.32f);
        show.change(5);
        for (int i=0;i<40;++i) show.advance(s,.01f);
        assert(show.colorProgress==1 && show.colors[2].r==palettes[ember].stops[2].r);
        show.setPalette(orchid);
        s.levels[0]=0;
        s.levels[5]=.25f;
        for (int i=0;i<600;++i) {
            if (i%50==0) ++s.beats;
            show.advance(s,.01f);
        }
        assert(show.palette==orchid);
        show.setPalette(followMusic);
        show.advance(s,.01f);
        assert(show.palette==glacier);
        puts("Mood, bass-drop override, independent fades and manual palette lock passed");
    }
    {
        Dynamics d;
        Signal s{};
        s.levels[3]=.002f;
        for (int i=0;i<200;i++) d.advance(s,.01f);
        assert(d.intensity<.1f);
        s.levels[3]=.05f;
        for (int i=0;i<100;i++) d.advance(s,.01f);
        assert(d.intensity>.5f && d.burst<.01f);
        for (int i=0;i<400;i++) {
            s.levels[0]=i%50<12 ? .3f : 0.f;
            d.advance(s,.01f);
            if (i==10) assert(d.intensity>.9f && d.burst>.7f);
            if (i>=180) assert(d.burst<.1f);
        }
    }
    {
        Analyzer analyzer(48000);
        Show show;
        show.clock.interval=32;
        show.mirror.select(4,true);
        int changes=0;
        for (int frame=0;frame<240;++frame) {
            float freq=frame<120 ? 88.f : 3500.f;
            for (int i=0;i<800;++i) {
                float sample=.1f*std::sin(6.2831853f*freq*((frame%60)*800+i)/48000.f);
                analyzer.push(sample,sample);
            }
            int previous=show.scene;
            show.advance(analyzer.signal(),1.f/60);
            if (previous!=show.scene) {
                ++changes;
                assert(frame>=120 && frame<150 && show.duration<=.42f);
                printf("Equal-level bass to treble shift triggered after %.0f ms\n",(frame-119)*1000.f/60);
            }
        }
        assert(changes==1 && show.mirror.current==5);
    }
    for (int kind=0;kind<4;++kind) {
        Show s;
        s.clock.interval=32;
        Signal input;
        input.levels[0]=.1f;
        for (int i=0;i<400;++i) {
            if (i%50==0) ++input.beats;
            input.levels[0]=i%50<8 ? .7f : .1f;
            s.advance(input,.01f);
            assert(s.scene==0);
        }
        for (int i=0;i<180;++i) {
            input.levels.fill(0);
            if (kind==0) input.levels[5]=.1f;
            if (kind==1) input.levels[0]=.005f;
            if (kind==2 && i>105) input.levels[0]=.1f;
            if (kind==3) {
                input.levels[0]=.1f;
                if (i%30==0) ++input.beats;
            }
            s.advance(input,.01f);
        }
        assert(family[s.scene]!=family[0]);
        auto radial = [](int id) { return id>=4 && id<=7; };
        assert(s.mirror.current!=2 && radial(s.mirror.current)!=radial(s.mirror.from));
        assert(s.duration<.45f);
    }
    puts("Section changes in spectrum, level, restart and tempo passed");
    Mirrors mirror;
    for (int i=0; i<32; ++i) {
        int before = mirror.current;
        int beats = mirror.remaining;
        assert(beats == 4 || beats == 8);
        for (int k=0; k<beats-1; ++k) mirror.advance(.5f,true);
        assert(mirror.current == before);
        mirror.advance(.5f,true);
        assert(mirror.current != before && mirror.current != 2 && mirror.current >= 1 && mirror.current <= 8);
        assert(mirror.from == before && mirror.blend == 0);
        mirror.advance(.33f,false);
        assert(mirror.blend > 0 && mirror.blend < 1);
        mirror.advance(.33f,false);
        assert(mirror.blend == 1);
    }
    mirror.select(2,true);
    for (int i=0; i<48; ++i) mirror.advance(.5f,true);
    assert(mirror.current==3);
    mirror.select(0);
    int before = mirror.current;
    mirror.advance(9.f,false);
    assert(mirror.current!=before);
    puts("Mirror shuffle timing, crossfades, lock and quiet passages passed");
    for (float period : {.25f, .5f, .75f}) for (int interval : {8,16,32}) {
        Show show;
        Signal signal;
        show.clock.interval = interval;
        show.colorChoice = shuffleColors;
        auto beat = [&] { ++signal.beats; show.advance(signal,period); };
        beat(); // The first onset anchors the count.
        int scenesSeen = 1, palettesSeen = 1 << show.palette;
        for (int i = 1; i <= 40; ++i) {
            int scene = show.scene, palette = show.palette;
            for (int n = 0; n < interval-1; ++n) beat();
            assert(show.scene == scene && show.palette == palette);
            beat();
            assert(show.scene != scene && show.palette != palette);
            assert(show.progress == 0 && show.weights[scene] == 1);
            assert(show.colors[0].r == palettes[palette].stops[0].r);
            if (i < sceneCount) scenesSeen |= 1 << show.scene;
            if (i < paletteCount) palettesSeen |= 1 << show.palette;
        }
        assert(scenesSeen == (1 << sceneCount)-1 && palettesSeen == (1 << paletteCount)-1);
        show.advance(signal,period);
        assert(show.weights[show.scene] == .5f && show.progress == .5f);
        show.paused = true;
        double time = show.time;
        beat();
        assert(time == show.time && show.progress == .5f && show.clock.count == 0);
        show.paused = false;
        show.advance(signal,period);
        assert(show.progress == 1 && show.weights[show.scene] == 1);
        assert(show.colors[2].b == palettes[show.palette].stops[2].b);
        int scene = show.scene;
        show.cycle = false;
        for (int i=0; i<64; ++i) beat();
        assert(show.scene == scene && show.clock.count == 0);
    }
    puts("Shuffle, 8/16/32 beats, two-beat fades, pause and resume passed");
}

// Keep these cases in step with the dancer light tests in sequence.test.mjs.
static void testDanceLight() {
    auto same=[](Color a, Color b) {
        return std::abs(a.r-b.r)<1e-5f && std::abs(a.g-b.g)<1e-5f && std::abs(a.b-b.b)<1e-5f;
    };
    auto middle=[](Color a, Color b) { return Color{(a.r+b.r)/2,(a.g+b.g)/2,(a.b+b.b)/2}; };
    Signal input{};
    auto play=[&](Show& show, float dt, bool beat, float level) {
        input.levels[0]=level;
        input.beats+=beat;
        show.advance(input,dt);
    };
    {
        Show show;
        show.setPalette(prism);
        show.cycle=false;
        const auto& stops=palettes[prism].stops;
        play(show,1,true,.002f);  // Too quiet to count as a hit.
        play(show,1,false,.1f);   // Loud, but no beat.
        assert(same(show.danceLight(),stops[2]));
        play(show,.01f,true,.1f);
        assert(same(show.danceLight(),stops[2]));
        play(show,.4f,true,.1f);  // A hit during the fade doesn't restart it.
        assert(same(show.danceLight(),middle(stops[2],stops[3])));
        play(show,.41f,false,0);
        assert(same(show.danceLight(),stops[3]));
        for (int i=0;i<500;++i) play(show,.01f,false,0);
        assert(same(show.danceLight(),stops[3]));
        play(show,.1f,true,.1f);
        play(show,.81f,false,.1f);
        assert(same(show.danceLight(),stops[4]));
        play(show,.1f,true,.1f);
        play(show,.81f,false,.1f);
        assert(same(show.danceLight(),stops[2]));
    }
    {
        // Both ends of a beat fade follow a palette change.
        Show show;
        show.cycle=false;
        play(show,.01f,true,.1f);
        show.setPalette(midnight);
        play(show,.4f,false,0);
        assert(show.colorProgress<1);
        assert(same(show.danceLight(),middle(show.colors[2],show.colors[3])));
        play(show,.6f,false,0);
        assert(same(show.danceLight(),palettes[midnight].stops[3]));
        show.paused=true;
        for (int id=0;id<paletteCount;++id) {
            show.setPalette(id);
            assert(same(show.danceLight(),palettes[id].stops[3]));
        }
    }
    puts("Dancer light beats, fades, silence and palette changes passed");
}

// Keep these cases in step with the Auto tests in sequence.test.mjs.
static void testAuto() {
    struct Case { float intensity; int gap; std::set<int> expected; };
    const Case cases[]{{.2f,0,{1,5}},{.8f,0,{1,2,3,5}},{.2f,207,{1,2,3,4,5}},{.8f,207,{1,2,3,4,5}}};
    for (const auto& test : cases) {
        DanceDirector director;
        Dynamics d;
        d.elapsed=4;
        d.intensity=test.intensity;
        std::set<int> seen;
        int picks=0, last=0;
        for (int i=0;i<20000;++i) {
            int before=director.peak+director.groove;
            d.dropAge=test.gap && i%test.gap==0 ? 0.f : 8.f;
            director.advance(.1f,.5f,d,true);
            if (director.peak+director.groove==before) continue;
            assert(director.mode!=last);
            last=director.mode;
            seen.insert(last);
            ++picks;
        }
        assert(seen==test.expected && picks>100);
    }
    DanceDirector pop;
    pop.mode=3;
    pop.phase=7.9f;
    Dynamics drop;
    drop.elapsed=2;
    drop.dropAge=0;
    assert(pop.advance(.01f,.5f,drop,true) && pop.mode==3);
    puts("Auto uses every mode, never picks one twice in a row and keeps Pop on a drop");
}

// Each dancer's lane. Checks that she stands in the middle of one and shares it with nobody.
static std::array<int,3> trioLanes(const DanceCast& cast) {
    std::array<int,3> lanes{};
    int used=0;
    for (int id=0;id<3;++id) {
        float center=cast.place(id).x+180;
        lanes[id]=int(std::round((center-184)/296));
        assert(std::abs(center-184-296*lanes[id])<=30);
        used|=1<<lanes[id];
    }
    assert(used==7);
    return lanes;
}

// Keep these cases in step with the Trio tests in sequence.test.mjs.
static void testTrio() {
    std::minstd_rand rng(42);
    for (int rotation=0;rotation<3;++rotation) {
        DanceCast cast;
        cast.mode=4;
        cast.rotation=rotation;
        cast.together=8;
        auto lanes=trioLanes(cast);
        for (int id=0;id<3;++id) assert(lanes[id]==(id+rotation)%3);
        while (cast.together>0) {
            bool flare=cast.together>1 && cast.together<=1+1.f/32;
            cast.advance(4,1.f/32,false,false,rng);
            // All three change lanes in the one step that starts the flare.
            if (flare) for (int& lane : lanes) lane=(lane+1)%3;
            assert(trioLanes(cast)==lanes);
        }
    }
    // A real drop, chosen by hand and by Auto.
    for (int dancers : {4,6}) for (float psychedelia : {0.f,1.f}) {
        Show show;
        show.dancers=dancers;
        show.psychedelia=psychedelia;
        show.dancerShare=1;
        show.cycle=false;
        Signal input{};
        int group=0, changes=0;
        std::array<int,3> lanes{};
        bool seen=false;
        for (int i=0;i<1000;++i) {
            // Four seconds of light kicks, then a heavy bass line with bright treble.
            bool kick=i%50<12;
            input.levels={kick ? (i<400 ? .004f : .15f) : 0,0,0,i<400 ? .12f : .025f,i<400 ? 0 : .05f,i<400 ? 0 : .05f};
            if (i%50==0) ++input.beats;
            show.advance(input,.01f);
            if (show.danceMode()!=4 || show.danceOpacity()<=0) continue;
            auto now=trioLanes(show.cast);
            group+=show.cast.together>0;
            changes+=seen && now!=lanes;
            lanes=now;
            seen=true;
        }
        assert(group>350 && group<450 && changes==1);
    }
    puts("Trio keeps three lanes through a drop and changes them in one step");
}

// Keep the cases for the picks in step with those in sequence.test.mjs.
// Plays scene changes on the beat count, or at sections, and lists the scenes.
static std::vector<int> scenePlay(Show& show, bool section, int n=200) {
    std::vector<int> seen;
    Signal input{};
    input.beats=show.previous;
    for (int i=0;i<n;++i) {
        // Music that returns after a pause counts as a section change.
        show.sections={};
        if (section) show.sections.age=show.sections.silence=2;
        show.clock.interval=section ? 32 : 1;
        show.clock.anchored=true;
        show.clock.age=0;
        input.levels={.2f};
        ++input.beats;
        show.advance(input,.5f);
        seen.push_back(show.scene);
    }
    return seen;
}
static unsigned setOf(const std::vector<int>& items) {
    unsigned set=0;
    for (int i : items) set|=1u<<i;
    return set;
}

static void testScenePicks() {
    for (bool section : {false,true}) {
        // All of 0, 3 and 11 are one family, so sections can't always contrast.
        for (unsigned on : {setOf({1,2,5,9}),setOf({0,3,11}),setOf({4,12}),everyPick(scenePicks)}) {
            Show show;
            show.setPicks(scenePicks,on);
            auto seen=scenePlay(show,section);
            assert(setOf(seen)==on);
            for (size_t i=1;i<seen.size();++i) assert(seen[i]!=seen[i-1]);
        }
        // One on is reached once, and none on keeps the scene. Colours and mirrors still change.
        for (auto [on,expected] : {std::pair{setOf({5}),5},std::pair{0u,7}}) {
            Show show;
            show.change(7,true);
            show.setPalette(shuffleColors);
            show.setPicks(scenePicks,on);
            assert(show.scene==7);
            scenePlay(show,section,1);
            assert(show.scene==expected);
            Signal rest{};
            rest.beats=show.previous;
            for (int i=0;i<20;++i) show.advance(rest,.1f);
            assert(show.progress==1);
            for (int i=0;i<20;++i) {
                int palette=show.palette, fold=show.mirror.current;
                scenePlay(show,section,1);
                assert(show.scene==expected && show.progress==1 && show.weights[expected]==1);
                assert(show.palette!=palette);
                if (section) assert(show.mirror.current!=fold);
            }
        }
    }
    // A section change leaves the family if a scene that is on allows it.
    Show show;
    show.setPicks(scenePicks,setOf({0,3,8,11,1}));
    int last=0;
    for (int scene : scenePlay(show,true)) {
        if (family[last]==0) assert(scene==1);
        last=scene;
    }
    // Everything can still be chosen by hand, and a change starts a new round.
    show.setPicks(scenePicks,setOf({2}));
    assert(show.sceneBag.first && show.sceneBag.bag.empty());
    for (int i=0;i<sceneCount;++i) {
        show.change(i);
        assert(show.scene==i);
    }
    puts("Shuffle keeps to the scenes that are on, with several, one and none on");
}

static void testDancePicks() {
    // Every set of modes, including those that miss a whole list, and one or none.
    for (unsigned on=0;on<=everyPick(dancePicks);++on)
        for (auto [intensity,gap] : {std::pair{.2f,0},std::pair{.8f,0},std::pair{.2f,207},std::pair{.8f,207}}) {
            DanceDirector director;
            Dynamics d;
            d.elapsed=4;
            d.intensity=intensity;
            int shown=0, mode=0;
            for (int i=0;i<4000;++i) {
                d.dropAge=gap && i%gap==0 ? 0.f : 8.f;
                director.advance(.1f,.5f,d,true,.5f,6,on);
                assert(!director.mode || (on>>(director.mode-1)&1));
                shown+=director.mode && director.mode!=mode;
                mode=director.mode;
            }
            assert(on ? shown>20 : shown==0);
        }
    Dynamics calm;
    calm.elapsed=4;
    calm.intensity=.2f;
    calm.dropAge=8;
    Dynamics drop=calm;
    drop.dropAge=0;
    // Without a mode from the list, go through the others in panel order.
    DanceDirector order;
    for (int mode : {2,3,4,2,3}) {
        order.mode=0;
        order.advance(.01f,.5f,calm,true,.5f,6,0b01110);
        assert(order.mode==mode);
    }
    // With none on, the dancers finish, fade out and return when a mode is switched on.
    for (float share : {.5f,1.f}) {
        DanceDirector d;
        auto play=[&](unsigned on, const Dynamics& now) { return d.advance(.5f,.5f,now,true,share,6,on); };
        for (int i=0;i<4;++i) play(everyPick(dancePicks),calm);
        int mode=d.mode;
        for (int i=0;i<3;++i) play(0,calm);
        assert(d.mode==mode && d.opacity==1); // Not cut off.
        for (int i=0;i<8;++i) play(0,calm);
        assert(d.opacity==(share==1 ? 1 : 0));
        while (d.phase!=0) play(0,calm);
        assert(d.opacity==0);
        for (int i=0;i<40;++i) {
            assert(!play(0,i%5 ? calm : drop));
            assert(d.mode==0 && d.opacity==0);
        }
        while (d.phase!=2) play(0,calm);
        play(0b01000,calm);
        assert(d.mode==4 && d.phase==3 && d.opacity==1); // The count goes on.
        // A mode chosen by hand shows even right after Auto had none to pick.
        d={};
        play(0,calm);
        assert(d.leaving);
        d.advance(.5f,.5f,calm,true,share,3,0);
        assert(d.mode==3 && d.opacity==1);
    }
    // A drop keeps Pop only while it is on.
    for (auto [on,expected] : {std::pair{0b11111u,3},std::pair{0b11011u,4},std::pair{0b00001u,1},std::pair{0u,3}}) {
        DanceDirector d;
        d.mode=d.last=3;
        d.phase=3;
        d.opacity=1;
        assert(d.advance(.1f,.5f,drop,true,.5f,6,on)==(on!=0));
        assert(d.mode==expected && (on ? d.opacity==1 : d.opacity<.8f && d.opacity>.6f));
    }
    // Show passes its switches on, and a mode chosen by hand ignores them.
    for (int dancers : {6,2}) {
        Show show;
        show.dancers=dancers;
        show.setPicks(dancePicks,0b10000);
        Signal input{};
        input.levels[0]=.12f;
        bool danced=false;
        for (int i=0;i<3000;++i) {
            if (i%50==0) ++input.beats;
            show.advance(input,.01f);
            if (show.danceOpacity()<=0) continue;
            danced=true;
            assert(show.danceMode()==(dancers==6 ? 5 : 2));
        }
        assert(danced);
    }
    puts("Auto keeps to the dance modes that are on, with several, one and none on");
}

static void testMirrorPicks() {
    // Bits follow the panel, and IDs the shader.
    auto shown=[](unsigned on) {
        std::set<int> ids;
        for (int i=0;i<mirrorCount-2;++i) if (on>>i&1) ids.insert(mirrorIds[i+1]);
        return ids;
    };
    for (bool section : {false,true}) for (unsigned on : {0b1000011u,0b0001100u,0b1010000u,0b0111111u,0b0000010u,0u}) {
        Show show;
        show.setPicks(mirrorPicks,on);
        show.cycle=section; // Otherwise only the timer changes the mirror.
        std::set<int> seen;
        int last=0;
        for (int i=0;i<400;++i) {
            scenePlay(show,section,1);
            int current=show.mirror.current;
            if (section && std::popcount(on)>1) assert(current!=last);
            last=current;
            if (i>20) seen.insert(current);
        }
        assert(seen==(on ? shown(on) : std::set{9}));
        assert(show.mirror.mode==0);
    }
    // At sections the usual ones come first, and staying doesn't cut a fade short.
    Mirrors mirror;
    mirror.select(0,false,0b1000101,0b11);
    assert(mirror.current==1);
    mirror.advance(.31f,false);
    mirror.select(0,false,0b1);
    assert(mirror.from==6 && mirror.current==1 && mirror.blend==.5f);
    mirror.advance(1,false);
    mirror.select(0,false,0b1);
    assert(mirror.blend==1);
    for (int i=1;i<mirrorCount;++i) {
        mirror.select(i,false,0);
        assert(mirror.current==mirrorIds[i]);
    }
    puts("Auto keeps to the mirrors that are on, with several, one and none on");
}

static void testStartAndSaving() {
    for (int i=0;i<30;++i) {
        Show show;
        show.setPicks(scenePicks,setOf({2,13}));
        show.setPicks(mirrorPicks,0b1000100);
        show.start();
        assert((show.scene==2 || show.scene==13) && show.progress==1 && show.weights[show.scene]==1 && show.weights[0]==0);
        assert((show.mirror.current==4 || show.mirror.current==8) && show.mirror.blend==1 && show.mirror.mode==0);
        Show none;
        none.setPicks(scenePicks,0);
        none.setPicks(mirrorPicks,0);
        none.start();
        assert(none.scene==0 && none.mirror.current==9 && none.mirror.blend==1 && none.mirror.mode==0);
        Show held;
        held.cycle=false;
        held.setPicks(scenePicks,setOf({2}));
        held.start();
        assert(held.scene==0 && held.mirror.current==6);
        Show all;
        all.start();
        assert(all.scene==0 && all.mirror.current==6);
    }
    for (int group : {scenePicks,dancePicks,mirrorPicks}) {
        assert(namesOff(group,everyPick(group)).empty() && picksWithout(group,L"")==everyPick(group));
        for (unsigned on=0;on<=everyPick(group);++on) assert(picksWithout(group,namesOff(group,on).c_str())==on);
    }
    assert(namesOff(dancePicks,0b10101)==std::wstring(L"Mirrors\0Trio\0",13));
    // Unknown names are ignored and left out of the next save.
    assert(picksWithout(dancePicks,L"Stage\0Haze\0Off\0haze\0Auto\0")==0b01111);
    puts("Picks apply at the start and survive saving by name");
}

// As in sequence.test.mjs, play 0.12 s kicks at 60 fps and record gate changes in seconds.
static std::vector<double> passage(Show& show,int frames,int bpm,float peak=.4f,float between=.15f) {
    Signal input{};
    input.beats=show.previous;
    std::vector<double> changes;
    double next=0;
    int last=-60;
    for (int i=0;i<frames;++i) {
        if (bpm && i==std::round(next)) {
            last=i;
            next+=3600./bpm;
            ++input.beats;
        }
        input.levels[0]=i-last<.12*60 ? peak : between;
        bool active=show.rhythm.active;
        double tempo=show.rhythm.tempo;
        show.advance(input,1.f/60);
        if (active!=show.rhythm.active) changes.push_back(i/60.);
        // In particular, don't switch between full and half speed at 159-166 BPM.
        if (active && show.rhythm.active)
            assert(std::max(tempo/show.rhythm.tempo,show.rhythm.tempo/tempo)<=1.25);
    }
    return changes;
}

static void testDanceRhythm() {
    for (int mode=1;mode<=6;++mode) {
        Show show;
        show.dancers=mode;
        show.dancerShare=1;
        assert(passage(show,15*60,120,.04f,.02f).empty());
        assert(passage(show,15*60,120,.075f,.03f).empty());
        assert(passage(show,15*60,0,0,.2f).empty());
        assert(passage(show,15*60,0,0,0).empty());
        assert(!show.danceOpacity() && !show.danceBeat);
        assert(passage(show,30*60,120)==std::vector{3.5});
        assert(std::abs(show.rhythm.tempo*60-120)<2 && show.danceOpacity()==1);

        // A 20 dB drop fades moving dancers evenly over 36 frames.
        Signal input=show.signal;
        int fading=0;
        for (int i=0;i<100;++i) {
            input.levels[0]=i%30<8 ? .04f : .015f;
            if (i%30==0) ++input.beats;
            double before=show.danceBeat;
            show.advance(input,1.f/60);
            if (!show.rhythm.active) ++fading;
            if (fading==1) assert(std::abs(i/60.-.8)<.1);
            float expected=std::max(0.f,1-float(fading)/36.f);
            assert(std::abs(show.danceOpacity()-expected)<1e-5f);
            if (expected>0) assert(show.danceBeat>before);
        }
        assert(!show.danceOpacity() && show.dancers==mode);
        assert(passage(show,15*60,120)==std::vector{3.5});
        assert(passage(show,15*60,120,.126f,.047f).empty()); // A 10 dB drop holds.
        assert(show.danceOpacity()==1);
    }
    for (int bpm:{60,75,80,84,159,163,164,166,174,240}) {
        Show show;
        show.dancerShare=1;
        auto changes=passage(show,60*60,bpm,.4f,bpm==84 ? 0 : .15f);
        if (bpm<84) assert(changes.empty());
        else {
            assert(changes.size()==1 && std::abs(changes[0]-420./bpm)<.1);
            assert(std::abs(show.rhythm.tempo*60-(bpm>159 ? bpm/2. : bpm))<3);
        }
        if (bpm==84) {
            passage(show,6,84); // End just after a hit to isolate the quiet timeout.
            auto quiet=passage(show,180,0,0,0);
            assert(quiet.size()==1 && std::abs(quiet[0]-.8)<.05);
        }
    }
    Show threshold, reference;
    assert(passage(threshold,600,120,.085f,.03f)==std::vector{3.5});
    passage(reference,60,0,0,.4f);
    assert(passage(reference,600,120,.09f,.03f)==std::vector{6.});

    Show breakdown, slow;
    passage(breakdown,15*60+1,120); // Include the kick at 15 s.
    auto lost=passage(breakdown,8*60,0,0,.2f);
    assert(lost.size()==1 && std::abs(lost[0]-1.25)<.1 && !breakdown.danceOpacity());
    assert(passage(breakdown,15*60,120)==std::vector{3.5});
    assert((passage(breakdown,15*60,100)==std::vector{3.6,8.4}));
    passage(slow,15*60,120);
    assert(passage(slow,15*60,60)==std::vector{11.});

    // Same ten minutes of irregular onsets as the web test, gaps of 0.25 to 1.1 s.
    Show irregular;
    Signal input{};
    std::minstd_rand0 rng(13);
    int next=0, last=0;
    for (int i=0;i<600*60;++i) {
        if (i==next) {
            ++input.beats;
            last=i;
            next+=int(std::round(15+51.*double(rng())/rng.modulus));
        }
        input.levels[0]=i-last<8 ? .4f : .15f;
        irregular.advance(input,1.f/60);
        assert(!irregular.rhythm.active && !irregular.danceOpacity());
    }

    // Miss every fourth beat. A peak five frames late counts from onset; six is too late.
    for (int delay:{5,6}) {
        DanceRhythm rhythm;
        for (int i=0;i<600;++i) {
            bool kick=i/30%4!=3;
            rhythm.advance(1./60,kick && i%30==0,kick && i%30<delay ? 0 : .15f,.4f);
            assert(rhythm.active==(delay==5 && i>=270+delay));
            if (i==270+delay && delay==5) assert(std::abs(rhythm.clock-rhythm.hits[7]-delay/60.)<1e-9);
        }
    }
    for (float ref:{.2f,1.f}) {
        DanceRhythm rhythm;
        auto play=[&](float level) {
            for (int i=0;i<240;++i) rhythm.advance(1./60,i%30==0,level,ref);
            return rhythm.active;
        };
        float enter=ref==1 ? .25f : .08f, exit=ref==1 ? .17f : .055f;
        assert(!play(enter-.001f) && play(enter) && play(exit) && !play(exit-.001f));
    }
    for (bool off:{false,true}) {
        Show show;
        passage(show,300,120);
        show.sourceChanged();
        assert(!show.rhythm.active && show.danceOpacity()==1);
        passage(show,18,0,0,0);
        float opacity=show.danceOpacity();
        assert(std::abs(opacity-.5)<1e-5);
        show.paused=true;
        passage(show,60,0,0,0);
        assert(show.danceOpacity()==opacity);
        if (off) show.dancers=0;
        else show.dancerShare=0;
        assert(!show.danceOpacity());
    }
    // Subdivisions drive scenes at full speed, but not dance phrases, edits or motion.
    Show fast;
    fast.dancers=4;
    fast.dancerShare=1;
    passage(fast,300,240);
    assert(std::abs(fast.clock.period-.25)<.01 && std::abs(fast.director.phase-6.5)<.2);
    fast.cast.together=8;
    fast.danceFX.age=0;
    passage(fast,60,0);
    assert(std::abs(fast.cast.together-6)<.1 && std::abs(fast.danceFX.age-2)<.1);
    assert(std::abs(fast.danceRate-fast.rhythm.tempo*(.65+.58*fast.dynamics.intensity))<.05);
    puts("Dance gate, tempo, pre-gain levels, breakdowns and moving fades passed");
}

int main(int argc, char**) {
    testDanceRhythm();
    testTiming();
    testAuto();
    testScenePicks();
    testDancePicks();
    testMirrorPicks();
    testStartAndSaving();
    testTrio();
    DanceCast cast;
    std::minstd_rand rng(42);
    DanceCast pop;
    pop.enter(3,rng);
    for (int scale : {1,1,2,4,8,4,2,1}) {
        pop.advance(3,1,true,false,rng);
        assert(pop.tileScale()==scale);
        pop.advance(3,.5f,false,false,rng);
        assert(pop.tileScale()==scale);
    }
    assert(pop.tileDancer(0)!=pop.tileDancer(1));
    for (int beat=9;beat<=51;++beat) {
        pop.advance(3,1,true,false,rng);
        assert(pop.tileScale()==(beat==51 ? 2 : 1));
        assert((pop.tileDancer(0)==pop.tileDancer(1))==(beat/16%2==1));
    }
    DanceCast grid;
    int directions=0;
    for (int phrase=0;phrase<6;++phrase) {
        grid.enter(3,rng);
        directions |= 1<<grid.ripple;
        // A drop never changes who dances in a tile.
        auto ownDancers=[&,solo=grid.solo]{
            for (int slot=0;slot<6;++slot) assert(grid.tileDancer(slot)==(phrase%2==0 ? (solo+slot)%3 : solo));
        };
        ownDancers();
        grid.advance(3,.1f,true,true,rng);
        assert(grid.tileSync==3 && grid.morph==0);
        ownDancers();
        grid.advance(3,2.5f,false,false,rng);
        assert(grid.tileSync==.5f);
        ownDancers();
        grid.enter(1,rng);
        assert(grid.tileSync==0);
    }
    assert(directions==63);
    int seen=0;
    for (int mode : {1,3,5}) {
        cast.enter(mode,rng);
        seen |= 1<<cast.solo;
        int selected=cast.solo;
        for (int i=0;i<15;++i) cast.advance(mode,1,true,false,rng);
        assert(cast.solo==selected);
    }
    assert(seen==7);
    int previous=cast.solo;
    cast.advance(5,1,true,false,rng);
    assert(cast.solo!=previous);
    assert(cast.previous==previous && cast.morph>0);
    cast.advance(4,.1f,true,true,rng);
    assert(cast.together==8);
    cast.advance(4,7.75f,false,false,rng);
    assert(cast.together==.25f);
    assert(cast.rotation==1);
    cast.advance(4,.25f,false,false,rng);
    assert(cast.rotation==1);
    assert(cast.together==0);
    cast.advance(4,1,true,true,rng);
    assert(cast.together==0);
    cast.advance(4,5,true,true,rng);
    assert(cast.together==8);
    cast.enter(1,rng);
    assert(cast.together==0 && cast.rotation==0);
    Show sliders;
    sliders.danceFX.blur=.4f;
    sliders.danceFX.trail=.5f;
    sliders.sensitivity=sliders.glow=1;
    sliders.psychedelia=.5f;
    assert(sliders.danceBlur()==.2f && sliders.danceTrail()==.25f);
    sliders.glow=0;
    assert(sliders.danceTrail()==0 && sliders.danceBlur()==.2f);
    sliders.psychedelia=0;
    assert(sliders.danceBlur()==0);
    DanceEffects fx;
    Dynamics loud;
    loud.elapsed=4;
    loud.intensity=.9f;
    loud.dropAge=0;
    loud.burst=.82f;
    Signal music{};
    fx.advance(.01f,.5f,true,loud,music,7);
    assert(fx.blur>0 && fx.trail>.7f);
    loud.dropAge=1;
    loud.burst=0;
    fx.advance(.125f,.5f,false,loud,music,7.3);
    assert(fx.sample(7.3)==7 && fx.sample(7.3,.125)==7.125);
    fx.advance(2,.5f,true,loud,music,11);
    fx.advance(.25f,.5f,false,loud,music,11.5);
    assert(fx.sample(11.5)==10.5 && fx.sample(11.5,.125)==10.625);
    for (int mode : {1,6}) {
        Show dance;
        dance.dancers=mode;
        dance.dancerShare=1;
        Signal input{};
        auto play=[&](float level,bool pulse,int frames) {
            input.levels[0]=level;
            for (int i=0;i<frames;i++) {
                if (pulse && i%30==0) ++input.beats;
                dance.advance(input,1.f/60);
            }
        };
        play(.002f,true,120);
        play(.12f,false,120);
        assert(!dance.danceOpacity() && !dance.danceBeat);
        play(.12f,true,240);
        assert(dance.danceOpacity()==1 && dance.danceBeat>0);
        play(.12f,false,120);
        assert(!dance.danceOpacity());
        play(.12f,true,240);
        assert(dance.danceOpacity()==1);
        play(0,false,60);
        assert(dance.danceOpacity()>0 && dance.danceOpacity()<1);
        play(0,false,30);
        assert(!dance.danceOpacity());
        dance.dancerShare=0;
        play(.12f,true,240);
        assert(!dance.danceOpacity());
    }
    testDanceLight();
    for (int rate : {44100, 48000, 96000}) testBands(rate);
    if (argc > 1) {
        CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        int result = testEndpoint();
        CoUninitialize();
        return result;
    }
}
