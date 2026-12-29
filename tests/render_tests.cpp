#include "graphics.h"
#include "controls.h"
#include <cstdio>
#include <cassert>
#include <map>
using namespace luma;

// Trio and Pop must draw every dancer and trail from her own footage. This paints
// the expected outlines straight from the recordings and compares them with the frame.
static void testOwnFootage(Graphics& gfx) {
    Show show;
    show.paused=true;
    show.director.opacity=1;
    show.weights={1e-6f}; // Nothing visible behind the dancers.
    show.dynamics.intensity=0;
    show.dynamics.burst=-.32f/.46f; // Cancels the sway, so the outlines are exactly the recorded ones.
    show.danceFX.trail=1;
    enum { background, dancer, trail };
    auto classes=[&] {
        std::vector<int> result;
        gfx.readPixels([&](BYTE* pixels, UINT pitch, UINT w, UINT h) {
            for (UINT y=0; y<h; ++y) for (UINT x=0; x<w; ++x) {
                const BYTE* bgra=pixels+y*pitch+x*4;
                result.push_back(std::max({bgra[0],bgra[1],bgra[2]})<25 ? dancer : bgra[0]>bgra[2]+30 ? trail : background);
            }
        });
        return result;
    };
    // Compares the parts of a grid that "id" gives a dancer. "paint" draws her at a delay in beats.
    auto check=[&](int cols, int rows, auto id, auto paint) {
        gfx.render(show);
        auto actual=classes();
        auto* target=gfx.overlay();
        ComPtr<ID2D1SolidColorBrush> brush;
        checkHR(target->CreateSolidColorBrush(D2D1::ColorF(0,0,1),&brush));
        float w=1280.f/cols, h=720.f/rows;
        target->BeginDraw();
        target->SetTransform(D2D1::Matrix3x2F::Identity());
        target->Clear(D2D1::ColorF(1,1,1));
        for (double lag : {.34,.16,0.}) {
            if (lag>0 && show.psychedelia==0) continue;
            brush->SetColor(lag>0 ? D2D1::ColorF(0,0,1) : D2D1::ColorF(0,0,0));
            for (int cell=0;cell<cols*rows;++cell) if (id(cell)>=0) paint(target,brush.Get(),cell,lag);
        }
        checkHR(target->EndDraw());
        auto expected=classes();
        for (int cell=0;cell<cols*rows;++cell) {
            if (id(cell)<0) continue;
            int seen[3]{}, wrong=0;
            for (int y=int(cell/cols*h)+4; y<int((cell/cols+1)*h)-4; ++y)
                for (int x=int(cell%cols*w)+4; x<int((cell%cols+1)*w)-4; ++x) {
                    int at=y*1280+x, want=expected[at];
                    // Skip the soft edges.
                    bool inside=true;
                    for (int step : {-2*1280,-2,2,2*1280}) inside&=expected[at+step]==want;
                    if (!inside) continue;
                    ++seen[want];
                    wrong+=actual[at]!=want;
                }
            assert(seen[dancer]>w*h/50);
            assert(show.psychedelia==0 || seen[trail]>0);
            assert(wrong<=seen[dancer]/100);
        }
    };

    show.dancers=show.cast.mode=4;
    show.colors.fill({1,1,1});
    for (float psychedelia : {0.f,1.f}) for (int rotation=0;rotation<3;++rotation)
        for (float together : {0.f,8.f,7.8f,7.5f,4.f,1.01f,1.f,.75f,.36f}) {
            // The rings and the flare light up the trails.
            if (psychedelia>0 && together>0 && together<=1) continue;
            show.psychedelia=psychedelia;
            show.cast.rotation=rotation;
            show.cast.together=together;
            show.danceBeat=2.3+rotation*5+together;
            check(3,1,[&](int lane){ return (lane+3-rotation)%3; },
                [&](ID2D1RenderTarget* target, ID2D1Brush* brush, int lane, double lag) {
                    int id=(lane+3-rotation)%3;
                    auto place=show.cast.place(id);
                    drawCreditDancer(target,brush,id,show.danceBeat-lag,(place.x+180)*4/3,360+place.y*4/3,720);
                });
        }
    puts("Every Trio dancer and trail keeps her own footage in every lane order");

    // Two of these colours give dark dancers on light tiles, and those tiles cover all six delays.
    show.dancers=show.cast.mode=3;
    show.colors={{{1,1,1},{1,1,1},{},{},{}}};
    show.cast.ripple=0;
    show.cast.soloBeats=3;
    std::minstd_rand rng(1);
    for (float psychedelia : {0.f,1.f}) for (int phrase : {0,3}) for (int solo=0;solo<3;++solo) {
        show.psychedelia=psychedelia;
        show.cast.popPhrase=phrase;
        show.cast.solo=solo;
        show.cast.morph=.42f;
        show.danceBeat=4.1+solo*4;
        show.cast.advance(3,.1f,false,true,rng);
        for (auto [beats,delay] : {std::pair{0.f,0.},std::pair{2.f,0.},std::pair{.5f,.05},std::pair{.5f,.1}}) {
            show.cast.advance(3,beats,false,false,rng);
            auto slot=[](int cell){ return (cell%6+cell/6*2)%6; };
            auto id=[&](int cell) {
                int color=(cell%6+cell/6*3)%5;
                return color<3 ? -1 : phrase==0 ? (solo+slot(cell))%3 : solo;
            };
            check(6,4,id,[&](ID2D1RenderTarget* target, ID2D1Brush* brush, int cell, double lag) {
                // Tiles show the dancer at 1.44 times her size and mirror every other tile.
                float x=(cell%6+.5f)*1280/6, y=(cell/6+.5f)*180, zoom=1.44f/3;
                float flip=(cell%6+cell/6*3)%2 ? -1.f : 1.f;
                target->PushAxisAlignedClip({x-640.f/6,y-90,x+640.f/6,y+90},D2D1_ANTIALIAS_MODE_ALIASED);
                target->SetTransform(D2D1::Matrix3x2F::Scale(flip,1,{x,y}));
                drawCreditDancer(target,brush,id(cell),show.danceBeat-lag-slot(cell)*delay,
                    x,y+(270*1.44f-.44f*72-270)/3,540*zoom);
                target->SetTransform(D2D1::Matrix3x2F::Identity());
                target->PopAxisAlignedClip();
            });
        }
    }
    puts("Every Pop tile and trail keeps its own dancer's footage through a drop");
}

static int run() {
    Graphics gfx(nullptr);
    gfx.resize(1280, 720);
    Show show;
    Controls ui;
    for (int i = 0; i < sceneCount; ++i) {
        show.change(i,true);
        show.mirror.select(i>=4 ? mirrorCount-1 : 5,true);
        show.time = 0;
        show.signal = {};
        show.beatAge = 2;
        for (int frame = 0; frame < 3; ++frame) {
            if (frame > 0) {
                auto& s = show.signal;
                s.bass = .75f;
                s.mid = .52f;
                s.treble = .39f;
                s.energy = .82f;
                s.kick = frame == 1 ? .75f : .11f;
                show.beatAge = frame == 1 ? .04f : .29f;
                for (int k = 0; k < bands; ++k)
                    s.spectrum[k] = .3f + .16f * cosf(k * .4f) + .12f * sinf(k * 1.7f);
                show.time = frame == 1 ? 3.2 : 16.4;
            }
            gfx.render(show);
            AudioState audio{Status::listening, L"Speakers", show.signal};
            ui.menu = frame == 2 ? std::array{Action::scene,Action::palette,Action::adjust,Action::device}[i%4] : Action::none;
            if (frame != 1) ui.draw(gfx.overlay(), show, audio, false, false, 1);
            wchar_t name[128];
            swprintf_s(name, L"build\\scene%d-%d.png", i, frame);
            gfx.save(name);
        }
        printf("Scene %d rendered\n", i);
    }
    show.director.opacity=1;
    for (int mode=1;mode<=5;++mode) {
        show.change(0,true);
        show.mirror.select(2,true);
        show.dancers=mode;
        show.cast.solo=mode==3 ? 2 : 1;
        show.danceBeat=mode==3 ? 16.*430/770 : mode*.83;
        show.dynamics.intensity=mode==1 ? .45f : .93f;
        gfx.render(show);
        wchar_t name[64];
        swprintf_s(name,L"build\\dance%d.png",mode);
        gfx.save(name);
    }
    show.dancers=3;
    show.cast.solo=2;
    show.danceBeat=16.*663.5/770;
    gfx.render(show);
    gfx.save(L"build\\elbow-check.png");
    show.dancers=0;
    show.dynamics.intensity=.55f;
    show.change(0,true);
    show.time = 5.2;
    // Check the final pixels, including the psychedelic post-processing pass.
    // A rainbow overlay can hide a correct palette in the constant buffer.
    show.paused = true;
    show.mirror.select(5,true);
    // Solo, Trio and Haze must not cover it with a colour of their own either.
    for (int mode : {0,1,4,5}) for (int id : {tidal,ember}) {
        show.dancers=mode;
        show.setPalette(id);
        gfx.render(show);
        gfx.readPixels([id](BYTE* pixels, UINT pitch, UINT w, UINT h) {
            uint64_t red=0, green=0;
            for (UINT y=0; y<h; ++y) for (UINT x=0; x<w; ++x) {
                const BYTE* bgra = pixels+y*pitch+x*4;
                green += bgra[1];
                red += bgra[2];
            }
            assert(id==tidal ? green>red*1.2 : red>green*1.2);
        });
    }
    puts("Tidal and Ember retain their dominant colors after post-processing");
    // Every lane must hold a dark silhouette throughout Trio's group part.
    show.dancers=4;
    for (float psychedelia : {0.f,1.f}) for (int rotation=0;rotation<3;++rotation)
        for (float together : {0.f,7.5f,7.f,4.f,1.01f,1.f,.75f}) {
            show.psychedelia=psychedelia;
            show.cast.rotation=rotation;
            show.cast.together=together;
            gfx.render(show);
            gfx.readPixels([](BYTE* pixels, UINT pitch, UINT w, UINT h) {
                UINT dark[3]{};
                for (UINT y=0; y<h; ++y) for (UINT x=0; x<w; ++x) {
                    const BYTE* bgra = pixels+y*pitch+x*4;
                    dark[x*3/w] += std::max({bgra[0],bgra[1],bgra[2]})<40;
                }
                for (UINT count : dark) assert(count>w*h/50);
            });
        }
    testOwnFootage(gfx);
    show.psychedelia=1;
    show.cast={};
    show.dancers=0;
    puts("Trio keeps a dancer in each lane");
    show.setPalette(tidal);
    show.setPalette(followMusic);
    show.paused = false;
    for (int m=1; m<mirrorCount; ++m) {
        show.mirror.select(m,true);
        gfx.render(show);
        if (show.mirror.current==3) gfx.readPixels([](BYTE* pixels, UINT pitch, UINT w, UINT h) {
            uint64_t error = 0;
            for (UINT y=0; y<h; ++y) for (UINT x=0; x<w; ++x) for (UINT c=0; c<3; ++c) {
                int pixel = pixels[y*pitch+x*4+c];
                error += abs(pixel-pixels[y*pitch+(w-1-x)*4+c]);
                error += abs(pixel-pixels[(h-1-y)*pitch+x*4+c]);
            }
            // Final dither is independent on each side.
            assert(error < uint64_t(w)*h*6*2);
            puts("Four-way mirror pixel symmetry passed");
        });
        wchar_t file[64];
        swprintf_s(file,L"build\\fold%d.png",m);
        gfx.save(file);
    }
    gfx.resize(510,400);
    ui.outputs.resize(12, {L"output", L"Speakers"});
    ui.outputs[0] = allOutputs;
    ui.menu = Action::device;
    gfx.render(show);
    ui.draw(gfx.overlay(),show,{Status::listening,L"Speakers"},false,false,1);
    assert(ui.page < int(ui.outputs.size()));
    assert(ui.at(220,168).action == Action::selectDevice);
    assert(ui.at(220,168).index == 0);
    gfx.save(L"build\\compact.png");
    ui.menu = Action::none;
    ui.draw(gfx.overlay(),show,{},false,false,1);
    assert(ui.at(57,335).action == Action::pause);
    assert(ui.at(450,335).action == Action::fullscreen);
    assert(ui.at(65,34).action == Action::about);
    // The app scales the controls to fit, so this is the smallest layout.
    gfx.resize(510,616);
    ui.menu = Action::about;
    gfx.render(show);
    ui.draw(gfx.overlay(),show,{},false,false,1);
    for (int i=0;i<3;i++) {
        auto hit=ui.at(210,342+64.f*i);
        assert(hit.action==Action::footage && hit.index==i);
    }
    assert(ui.at(442,133).action==Action::about);
    gfx.save(L"build\\about-native.png");
    // Both tall panels fit, and every control of the picks panel can be reached.
    show.setPicks(scenePicks,everyPick(scenePicks)^1<<4);
    show.setPicks(dancePicks,1<<2);
    show.setPicks(mirrorPicks,0);
    for (auto menu : {Action::picks,Action::adjust}) {
        ui.menu = menu;
        ui.focus = menu == Action::picks ? 5 : -1;
        gfx.render(show);
        ui.draw(gfx.overlay(),show,{},false,false,1);
        std::map<int,D2D1_RECT_F> controls;
        bool reset = false, row = false;
        for (int y=0;y<616;y+=3) for (int x=0;x<510;x+=3) {
            auto hit = ui.at(float(x),float(y));
            reset |= hit.action == Action::reset;
            row |= hit.action == Action::picks;
            if (hit.action != Action::pick) continue;
            auto b = hit.bounds;
            assert(b.left>=22 && b.right<=488 && b.top>=20 && b.bottom<=506);
            controls[hit.index] = b;
        }
        assert(int(controls.size()) == (menu == Action::picks ? pickControls : 0));
        assert(reset == (menu == Action::adjust) && row == reset);
        for (auto& [i,a] : controls) for (auto& [j,b] : controls)
            assert(i==j || a.right<=b.left || b.right<=a.left || a.bottom<=b.top || b.bottom<=a.top);
        gfx.save(menu == Action::picks ? L"build\\picks.png" : L"build\\adjustments.png");
    }
    static_assert(pickControl(2).group==scenePicks && pickControl(2).item==0);
    static_assert(pickControl(18).group==dancePicks && pickControl(18).item==allOn);
    static_assert(pickControl(pickControls-1).group==mirrorPicks && pickControl(pickControls-1).item==mirrorCount-3);
    puts("The picks panel and Adjustments fit the smallest layout");
    ui.menu = Action::none;
    ui.warning = true;
    gfx.render(show);
    ui.draw(gfx.overlay(),show,{},false,false,1);
    assert(ui.at(130,363).action == Action::accept);
    assert(ui.at(484,26).action == Action::close);
    assert(ui.at(57,551).action == Action::none);
    assert(ui.at(65,34).action == Action::none);
    gfx.readPixels([](BYTE* pixels, UINT pitch, UINT w, UINT h) {
        for (UINT y=h-60; y<h; ++y) for (UINT x=0; x<w; ++x) {
            const BYTE* bgra = pixels+y*pitch+x*4;
            assert(bgra[0]==0x14 && bgra[1]==0x0b && bgra[2]==0x0b);
        }
    });
    gfx.save(L"build\\warning.png");
    puts("The warning hides the visuals and controls");
    ui.warning = false;
    ui.draw(gfx.overlay(),show,{},true,false,0);
    assert(ui.at(57,551).action == Action::none);
    puts("Compact viewport, device scrolling and hidden controls passed");
    return 0;
}
int main() {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    try { run(); }
    catch (HRESULT error) { printf("Graphics failed %08lx\n", error); return 1; }
    CoUninitialize();
}
