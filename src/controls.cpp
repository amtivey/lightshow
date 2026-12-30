#include "controls.h"
#include <numbers>
#include <string_view>
#include <utility>

namespace luma {
using enum Action;
using namespace D2D1;
constexpr UINT32 white = 0xf6f6ff, muted = 0xb6b7c9, accent = 0xb5a6ff;

Controls::Controls() {
    checkHR(DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED, __uuidof(IDWriteFactory),
                                reinterpret_cast<IUnknown**>(factory.GetAddressOf())));
    const float sizes[]{14.f, 15.f, 12.f, 17.f};
    for (int i = 0; i < 4; ++i) {
        auto weight = i == 3 ? DWRITE_FONT_WEIGHT_BOLD : i == 0 ? DWRITE_FONT_WEIGHT_MEDIUM : DWRITE_FONT_WEIGHT_SEMI_BOLD;
        checkHR(factory->CreateTextFormat(L"Segoe UI", nullptr, weight, DWRITE_FONT_STYLE_NORMAL,
            DWRITE_FONT_STRETCH_NORMAL, sizes[i], L"en-us", &fonts[i]));
        fonts[i]->SetWordWrapping(DWRITE_WORD_WRAPPING_NO_WRAP);
        fonts[i]->SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_CENTER);
        ComPtr<IDWriteInlineObject> ellipsis;
        checkHR(factory->CreateEllipsisTrimmingSign(fonts[i].Get(), &ellipsis));
        DWRITE_TRIMMING trimming{DWRITE_TRIMMING_GRANULARITY_CHARACTER};
        fonts[i]->SetTrimming(&trimming, ellipsis.Get());
    }
}
ID2D1SolidColorBrush* Controls::ink(UINT32 rgb, float alpha) {
    brush->SetColor(ColorF(rgb, alpha * opacity));
    return brush.Get();
}
void Controls::stroke(float x, float y, float x2, float y2, UINT32 rgb, float size, float alpha) {
    dc->DrawLine(Point2F(x, y), Point2F(x2, y2), ink(rgb, alpha), size);
}
void Controls::dot(float x, float y, float r, UINT32 rgb, float alpha) {
    dc->FillEllipse(Ellipse(Point2F(x,y),r,r), ink(rgb,alpha));
}
void Controls::box(float x, float y, float w, float h, float radius, UINT32 rgb, float alpha) {
    dc->FillRoundedRectangle(RoundedRect(RectF(x,y,x+w,y+h),radius,radius), ink(rgb, alpha));
}
void Controls::label(std::wstring_view str, float x, float y, float w, int font, UINT32 rgb, DWRITE_TEXT_ALIGNMENT align) {
    auto fmt = fonts[font].Get();
    fmt->SetTextAlignment(align);
    dc->DrawText(str.data(), UINT32(str.size()), fmt, RectF(x,y-15,x+w,y+15), ink(rgb), D2D1_DRAW_TEXT_OPTIONS_CLIP);
}
void Controls::panel(float x, float y, float w, float h, float r) {
    hits.push_back({surface,0,RectF(x,y,x+w,y+h)});
    for (int i = 1; i <= 7; ++i)
        box(x-i*2, y-i*1.5f+5, w+i*4, h+i*3, r+i*2, 0, .046f);
    box(x,y,w,h,r,0x151522,.965f);
    dc->DrawRoundedRectangle(RoundedRect(RectF(x+.5f,y+.5f,x+w-.5f,y+h-.5f),r,r), ink(white,.19f), 1);
}
void Controls::warningText(float x, float y) {
    // The web app and README.md use the same words.
    constexpr std::wstring_view text = L"Luma shows flashing lights and patterns that may trigger seizures in people with "
        L"photosensitive epilepsy. If you feel unwell, stop and seek medical advice.";
    auto fmt = fonts[0].Get();
    fmt->SetTextAlignment(DWRITE_TEXT_ALIGNMENT_LEADING);
    fmt->SetWordWrapping(DWRITE_WORD_WRAPPING_WRAP);
    dc->DrawText(text.data(), UINT32(text.size()), fmt, RectF(x,y,x+400,y+60), ink(white));
    fmt->SetWordWrapping(DWRITE_WORD_WRAPPING_NO_WRAP);
}
void Controls::arrow(float x, float y, int dir) {
    stroke(x-4,y-2*dir,x+.5f,y+2.3f*dir,muted,1.55f);
    stroke(x-.5f,y+2.3f*dir,x+4,y-2*dir,muted,1.55f);
}
void Controls::checkmark(float x, float y) {
    stroke(x-6,y,x-1,y+4,accent,2);
    stroke(x-2,y+4,x+6,y-5,accent,2);
}
void Controls::sceneIcon(float x, float y, int index) {
    if (index>=4) {
        for (int i=0;i<40;i++) {
            auto petal = [&](int j) {
                float a = j*.15707963f, r = 8+3*cosf(a*(3+index%6));
                return Point2F(x+r*cosf(a),y+r*sinf(a));
            };
            dc->DrawLine(petal(i),petal(i+1),ink(accent),1.5f);
        }
        return;
    }
    if (index == 0) {
        for (int j = -1; j <= 1; ++j) {
            for (int i = -11; i < 11; ++i) {
                auto wave = [&](float dx) { return y + 4.6f*j - 2.55f*sinf(dx*.32f + .38f*j); };
                stroke(x+i,wave(float(i)),x+i+1,wave(float(i+1)),accent,1.65f);
            }
        }
    } else if (index == 1) {
        for (float r : {6.f,9.5f}) dc->DrawEllipse(Ellipse(Point2F(x,y),r,r),ink(accent),1.6f);
    } else if (index == 2) {
        for (int j = 0; j < 11; ++j) {
            float a = j*.5712f;
            stroke(x+cosf(a)*4,y+sinf(a)*4,x+cosf(a+.25f)*11,y+sinf(a+.25f)*11,accent,1.6f);
        }
    } else {
        for (int j = -1; j <= 1; ++j) {
            stroke(x-10,y+j*4+3,x,y+j*4-3,accent,1.6f);
            stroke(x,y+j*4-3,x+10,y+j*4+3,accent,1.6f);
        }
    }
}
void Controls::swatch(float x, float y, int index) {
    for (int i = 0; i < 5; ++i) {
        auto c = palettes[index].stops[i];
        UINT32 rgb = UINT32(sqrtf(c.r)*255)*65536 + UINT32(sqrtf(c.g)*255)*256 + UINT32(sqrtf(c.b)*255);
        dot(x+i*10,y,6.6f,rgb);
    }
}
bool Controls::button(Action act, float x, float y, float w, float h, int i, bool on) {
    hits.push_back({act,i,RectF(x,y,x+w,y+h)});
    bool hover = mx >= x && mx < x+w && my >= y && my < y+h;
    if (hover || on || menu == act)
        box(x,y,w,h, w == h ? h*.5f : 10, on || menu == act ? 0xb7a3ff : white, hover ? .15f : .10f);
    return hover;
}
Hit Controls::at(float x, float y) const {
    for (auto it = hits.rbegin(); it != hits.rend(); ++it) {
        auto r = it->bounds;
        if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return *it;
    }
    return {};
}

void Controls::heading(const Show&, const AudioState& audio, bool full, bool maximized) {
    float y = 34;
    if (button(about,16,y-19,120,38) && menu==none && idle>.4f) {
        box(18,57,116,26,10,0x151522,.94f);
        label(L"About Luma   I",29,70,98,2);
    }
    constexpr float bars[]{4, 9, 14, 8, 4};
    constexpr UINT32 hues[]{0x6edcff,0x8fa8ff,0xa78bff,0xd27afa,0xff8cc5};
    for (int i = 0; i < 5; ++i) {
        float x = 29 + 6.f*i, size = bars[i];
        stroke(x-1.4f,y+size-1,x+1.4f,y-size+1,hues[i],3.8f);
        dot(x-1.4f,y+size-1,1.88f,hues[i]);
        dot(x+1.4f,y-size+1,1.88f,hues[i]);
    }
    float pen = 67;
    for (int i = 0; i < 4; ++i) {
        label(std::wstring_view(L"LUMA"+i,1),pen,y-.5f,18,3);
        pen += std::array<float,4>{13,16,20,15}[i];
    }
    stroke(148,y-10,148,y+10,white,1,.21f);
    const bool ready = audio.status == Status::listening;
    bool automatic = pinned.id.empty();
    float area = automatic ? 143.f : std::min(310.f, width-330.f);
    if (!ready) area = 188;
    float x = 162;
    button(device,x,y-17,area,34);
    UINT32 status = ready ? 0x65ebc3 : 0xffbb6a;
    dot(x+16,y,7,status,.095f);
    dot(x+16,y,3.45f,status);
    const wchar_t* text = automatic ? L"System audio" : pinned.name.c_str();
    if (!ready) text = audio.status == Status::connecting ? L"Connecting…" : L"Retrying audio…";
    label(text,x+30,y-.4f,area-55,0,0xe6e6f3);
    arrow(x+area-15,y,menu == device ? -1 : 1);
    float strength = audio.signal.energy;
    if (ready && strength > .005f && x+area+56 < width-(full ? 14 : 160)) {
        for (int i = 0; i < 12; ++i) {
            float v = audio.signal.spectrum[4+5*i];
            float h = 2 + std::min(18.f, 22.f*v);
            box(x+area+8+3.6f*i,y-h*.5f,2,h,1,0x87eed8,.87f);
        }
    }
    windowButtons(full,maximized);
}

void Controls::windowButtons(bool full, bool maximized) {
    if (full) return;
    for (int i = 0; i < 3; ++i) {
        float cx = width - 26 - 44.f*i;
        float cy = 26;
        auto act = std::array{close,maximize,minimize}[i];
        bool hot = button(act,cx-18,cy-18,36,36);
        if (i == 0) {
            if (hot) dot(cx,cy,18,0xcc4655);
            stroke(cx-5,cy-5,cx+5,cy+5,white,1.35f);
            stroke(cx+5,cy-5,cx-5,cy+5,white,1.35f);
        } else if (i == 1) {
            float s = maximized ? 4.f : 5.f;
            if (maximized) {
                dc->DrawRectangle(RectF(cx-3,cy-6,cx+6,cy+3), ink(white),1.2f);
                cx -= 1;
                cy += 1;
                box(cx-s,cy-s,s*2,s*2,0,0x11111f);
            }
            dc->DrawRectangle(RectF(cx-s,cy-s,cx+s,cy+s), ink(white),1.2f);
        } else stroke(cx-5,cy,cx+5,cy,white,1.35f);
    }
}

void Controls::toolbar(const Show& show, bool full) {
    float left = roundf(width / 2 - 233);
    float y = height - 65;
    panel(left,y-34,466,68,34);
    auto cx = [&](float dx) { return left + dx; };
    auto tool = [&](Action act, float dx, std::wstring_view title, float w = 42) {
        float x = cx(dx);
        if (button(act,x-w*.5f,y-21,w,42) && idle > .48f && menu == none) {
            float tw = 28.f + title.size() * 6.35f;
            box(x-tw*.5f,y-78,tw,30,9,0x222231,.98f);
            label(title,x-tw*.5f,y-64,tw,2,white,DWRITE_TEXT_ALIGNMENT_CENTER);
        }
        return x;
    };
    float x = tool(pause,35,show.paused ? L"Resume   Space" : L"Pause   Space",44);
    dot(x,y,22,white);
    if (show.paused) {
        for (int i = 0; i < 14; ++i)
            stroke(x-5+i,y-8+i*.57f,x-5+i,y+8-i*.57f,0x141423,1.25f);
    } else {
        for (int i : {-1,1}) box(x+i*4-2.1f,y-8,4.2f,16,1.35f,0x151521);
    }
    for (int i : {-1,1}) {
        x = i == -1 ? tool(previous,91,L"Previous   ←") : tool(next,257,L"Next   →");
        stroke(x-3*i,y-6,x+3.5f*i,y+.6f,white,1.95f);
        stroke(x-3*i,y+6,x+3.5f*i,y-.6f,white,1.95f);
    }
    x = tool(scene,174,L"Choose scene",122);
    sceneIcon(x-41,y,show.scene);
    label(scenes[show.scene],x-21,y-.5f,62,1);
    arrow(x+45,y,menu == scene ? 1 : -1);
    stroke(cx(289),y-12,cx(289),y+12,white,1,.17f);
    x = tool(palette,326,L"Color palette   P");
    // Rounded color wheel, with a luminous center.
    auto& stops = show.colors;
    for (int i = 0; i < 80; ++i) {
        float a = i*std::numbers::pi_v<float>/40;
        float u = i*.0625f;
        Color s = stops[int(u)], e = stops[(int(u)+1)%5];
        auto channel = [u](float a, float b) { return UINT32(255*sqrtf(std::lerp(a,b,u-int(u)))); };
        UINT32 rgb = (channel(s.r,e.r)<<16) | (channel(s.g,e.g)<<8) | channel(s.b,e.b);
        stroke(x,y,x+11.6f*sinf(a),y+11.6f*cosf(a),rgb,1.8f);
    }
    for (int i = 1; i <= 10; ++i) dot(x,y,float(i),white,.09f);
    x = tool(adjust,377,L"Adjustments   S");
    for (int i : {-1,1}) {
        float sy = y+i*5;
        stroke(x-10,sy,x+10,sy,white,1.65f);
        dot(x-4*i,sy,3.7f,white);
        dot(x-4*i,sy,2,0x151522);
    }
    x = tool(fullscreen,428,full ? L"Exit full screen   F" : L"Full screen   F");
    for (int i : {-1,1}) for (int j : {-1,1}) {
        float a = full ? 3.5f : 9, b = full ? 9 : 3.5f;
        stroke(x+(a+(full ? -1 : 1))*i,y+a*j,x+b*i,y+a*j,white,1.9f);
        stroke(x+a*i,y+a*j,x+a*i,y+b*j,white,1.9f);
    }
    float bottom = y - 45;
    if (menu == adjust) settings(show,std::min(width-302,cx(377)-145),bottom);
    if (menu == picks) picksPanel(show,left,bottom);
    if (menu != palette && menu != scene) return;
    bool colors = menu == palette;
    int n = colors ? paletteCount+2 : sceneCount;
    float step = colors ? 38.f : 42.f;
    float h = (colors ? n : 8)*step + 53, top = bottom - h;
    x = cx(colors ? 210.f : 20.f);
    panel(x,top,colors ? 224.f : 426.f,h,19);
    label(colors ? std::wstring(L"Color palette · ")+palettes[show.palette].name : L"Scene",x+19,top+23,190,2,muted);
    for (int i = 0; i < n; ++i) {
        int choice = colors ? i-2 : i;
        bool on = choice == (colors ? show.colorChoice : show.scene);
        x = cx(colors ? 210.f : 20.f+206*(i%2));
        float cy = top+62+step*(colors ? i : i/2);
        button(colors ? selectPalette : selectScene,x+9,cy-step/2+1,202,step-2,choice,on);
        if (colors && choice>=0) swatch(x+27,cy,choice);
        else sceneIcon(x+31,cy,colors ? i*2 : i);
        float dx = colors && choice>=0 ? 87.f : 57.f;
        const wchar_t* name = !colors ? scenes[i] : choice==followMusic ? L"Follow music" :
                              choice==shuffleColors ? L"Shuffle" : palettes[choice].name;
        label(name,x+dx,cy-.5f,choice<0 ? 132.f : 105.f);
        if (on) checkmark(x+193,cy);
        else if (!colors) label(std::to_wstring(i+1),x+184,cy,24,2,muted);
    }
}

void Controls::settings(const Show& show, float x, float bottom) {
    float top = bottom - 490;
    panel(x,top,290,490,19);
    label(L"Adjustments",x+20,top+25,160,1);
    button(reset,x+211,top+11,63,30);
    label(L"Reset",x+211,top+25,63,0,accent,DWRITE_TEXT_ALIGNMENT_CENTER);
    float values[]{show.sensitivity,show.motion,show.glow,show.psychedelia,show.dancerShare};
    const wchar_t* names[]{L"Sensitivity",L"Motion",L"Glow",L"Psychedelia",L"Dancers"};
    for (int i = 0; i < 5; ++i) {
        float y = top+57+41*i;
        label(names[i],x+20,y,168);
        int percent=lroundf(values[i]*100);
        auto value=std::to_wstring(percent)+L"%";
        label(value,x+191,y,79,2,muted,DWRITE_TEXT_ALIGNMENT_TRAILING);
        float pos = values[i]*(i==4 ? 248 : 124);
        y += 18;
        auto r = RectF(x+21,y-13,x+269,y+13);
        hits.push_back({slider,i,r});
        box(r.left,y-2,248,4,2,white,.18f);
        box(r.left,y-2,pos,4,2,accent);
        dot(r.left+pos,y,6.6f,white);
    }
    button(picks,x+9,bottom-51,272,41);
    label(L"Shuffle and Auto picks",x+20,bottom-31,220);
    stroke(x+260,bottom-35,x+264,bottom-30.5f,accent,1.7f);
    stroke(x+260,bottom-26,x+264,bottom-30.5f,accent,1.7f);
    bottom -= 42;
    stroke(x+20,bottom-190,x+270,bottom-190,white,1,.11f);
    for (auto action : {mirror,dancers}) {
        float center = bottom-(action==mirror ? 164.5f : 122.5f);
        label(action==mirror ? L"Mirrors" : L"Dance mode",x+20,center,86);
        for (int dir : {-1,1}) {
            float cx = x+190+dir*67;
            button(action,cx-16,center-16,32,32,dir);
            stroke(cx-dir*2,center-4,cx+dir*2,center+.5f,accent,1.7f);
            stroke(cx-dir*2,center+4,cx+dir*2,center-.5f,accent,1.7f);
        }
        button(action,x+140,center-16,100,32);
        label(action==mirror ? mirrors[show.mirror.mode] : danceNames[show.dancers],x+140,center,100,0,accent,DWRITE_TEXT_ALIGNMENT_CENTER);
    }
    stroke(x+20,bottom-97,x+270,bottom-97,white,1,.11f);
    button(cycle,x+9,bottom-94,272,41);
    label(L"Shuffle scenes",x+20,bottom-74,207);
    toggle(x+230,bottom-73.5f,show.cycle);
    for (int i=0; i<3; ++i) {
        int beats = 8 << i;
        float left = x+15+87*i;
        bool selected = show.cycle && show.clock.interval == beats;
        button(cadence,left,bottom-48,84,33,beats,selected);
        label(std::to_wstring(beats)+L" beats",left,bottom-32,84,2,selected?accent:muted,DWRITE_TEXT_ALIGNMENT_CENTER);
    }
}
void Controls::toggle(float x, float y, bool on) {
    box(x,y-10.5f,39,21,10.5f,on ? 0x9277f4 : 0x444455);
    dot(x+(on ? 28 : 11),y,7.5f,white);
}
static std::wstring picksStatus(int group, unsigned on) {
    auto names = pickGroups[group].names;
    if (!on) return std::array{L"Keeps the current scene",L"No dancers",L"No mirrors"}[group];
    if (std::has_single_bit(on)) return std::wstring(group == dancePicks ? L"Only " : L"Stays on ")+names[std::countr_zero(on)];
    return std::to_wstring(std::popcount(on))+L" of "+std::to_wstring(names.size());
}
void Controls::picksPanel(const Show& show, float x, float bottom) {
    constexpr float row = 30, title = 34, cell = 149;
    auto rows = [](const PickGroup& group) { return (int(group.names.size())+2)/3; };
    float h = 42+12;
    for (auto& group : pickGroups) h += title+row*rows(group);
    float y = bottom-h;
    panel(x,y,466,h,19);
    label(L"Shuffle and Auto picks",x+20,y+24,300,1);
    y += 42;
    int index = 0;
    auto control = [&](float left, float top, float w, float size) {
        button(pick,left,top,w,size,index);
        if (index++ == focus)
            dc->DrawRoundedRectangle(RoundedRect(RectF(left+1,top+1,left+w-1,top+size-1),9,9),ink(0xbdaafa),2);
    };
    for (int g = 0; g < int(std::size(pickGroups)); ++g) {
        auto& group = pickGroups[g];
        label(std::wstring(group.title)+L" · "+picksStatus(g,show.picks[g]),x+20,y+17,300,2,muted);
        for (int i : {0,1}) {
            float left = x+332+62*i;
            control(left,y+3,62,28);
            label(i ? L"All off" : L"All on",left,y+16.5f,62,2,accent,DWRITE_TEXT_ALIGNMENT_CENTER);
        }
        y += title;
        for (int i = 0; i < int(group.names.size()); ++i) {
            float left = x+9+cell*(i%3), top = y+row*(i/3);
            control(left,top,cell,row);
            label(group.names[i],left+11,top+row/2-.5f,84);
            toggle(left+cell-50,top+row/2,show.picks[g]>>i&1);
        }
        y += row*rows(group);
    }
}
void Controls::devices(const AudioState& audio) {
    float x = std::min(158.f,width-422), y = 62;
    int n = int(outputs.size());
    page = std::min(n, std::max(1, int((height-200)/37)));
    offset = std::clamp(offset,0,n-page);
    float h = 98.f + 37*page;
    panel(x,y,404,h,18);
    label(L"Playback device",x+20,y+23,210,2,muted);
    if (page < n) {
        button(scroll,x+310,y+8,36,30,-1);
        arrow(x+328,y+23,-1);
        button(scroll,x+350,y+8,36,30,1);
        arrow(x+368,y+23,1);
    }
    std::wstring automatic = pinned.id.empty() && !audio.device.empty()
        ? L"Default  ·  " + audio.device : L"System audio (follow default)";
    for (int i = -1; i < page; ++i) {
        int index = i == -1 ? -1 : i+offset;
        float cy = i == -1 ? y+60 : y+106+i*37;
        bool on = index == -1 ? pinned.id.empty() : outputs[index].id == pinned.id;
        button(selectDevice,x+9,cy-18,386,36,index,on);
        label(index == -1 ? automatic : outputs[index].name,x+20,cy-.5f,336);
        if (on) checkmark(x+374,cy);
    }
    stroke(x+20,y+83,x+384,y+83,white,1,.1f);
}

void Controls::warningPanel() {
    float x=(width-444)/2, top=(height-196)/2;
    panel(x,top,444,196,19);
    label(L"Photosensitivity warning",x+22,top+29,400,3);
    warningText(x+22,top+54);
    bool hover = button(accept,x+22,top+132,150,42);
    box(x+22,top+132,150,42,21,hover ? 0xffffff : 0xe3dcff);
    label(L"Continue   Enter",x+22,top+152.5f,150,0,0x17132d,DWRITE_TEXT_ALIGNMENT_CENTER);
}

void Controls::draw(ID2D1RenderTarget* target, const Show& show, const AudioState& audio,
                    bool full, bool maximized, float alpha) {
    hits.clear();
    if (alpha <= 0) return;
    opacity = alpha;
    dc = target;
    auto size = dc->GetSize();
    width = size.width / scale;
    height = size.height / scale;
    dc->BeginDraw();
    dc->SetTransform(Matrix3x2F::Scale(scale,scale));
    dc->SetTextAntialiasMode(D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE);
    checkHR(dc->CreateSolidColorBrush(ColorF(0xffffff),&brush));
    if (warning) {
        dc->Clear(ColorF(0x0b0b14));
        windowButtons(full,maximized);
        warningPanel();
    } else {
        heading(show,audio,full,maximized);
        toolbar(show,full);
    }
    if (menu == device) devices(audio);
    if (menu == about) {
        float x=(width-444)/2, top=std::min((height-408)/2,height-507);
        panel(x,top,444,408,19);
        label(L"About Luma",x+22,top+29,260,3);
        button(about,x+391,top+11,36,36);
        stroke(x+403,top+23,x+415,top+35,white,1.6f);
        stroke(x+403,top+35,x+415,top+23,white,1.6f);
        label(L"Created by Mat Tivey",x+22,top+57,340,1,accent);
        label(L"© 2026 Mat Tivey · MIT License",x+190,top+57,232,2,muted,DWRITE_TEXT_ALIGNMENT_TRAILING);
        stroke(x+22,top+83,x+422,top+83,white,1,.15f);
        label(L"Photosensitivity warning",x+22,top+101,364,1);
        warningText(x+22,top+115);
        label(L"Dance footage on Pexels",x+22,top+193,364,1);
        constexpr const wchar_t* locations[]{L"Window",L"Red studio",L"Pink studio"};
        constexpr const wchar_t* videos[]{L"Video by RDNE Stock project",L"Video by Andres Daza",L"Video by Katrin Bolovtsova"};
        constexpr UINT32 hues[]{0x83d5ff,0xff8877,0xf7a1ee};
        for (int i=0;i<3;i++) {
            float cy=top+238+64.f*i;
            button(footage,x+12,cy-31,420,62,i);
            box(x+22,cy-28,48,56,8,hues[i],1);
            drawCreditDancer(dc,ink(0x100e1e),i,show.danceBeat,x+46,cy,56);
            label(locations[i],x+86,cy-11,270,1,hues[i]);
            label(videos[i],x+86,cy+11,280,0);
            stroke(x+402,cy+4,x+412,cy-6,accent,1.5f);
            stroke(x+403,cy-6,x+412,cy-6,accent,1.5f);
            stroke(x+412,cy-6,x+412,cy+3,accent,1.5f);
        }
    }
    brush.Reset();
    checkHR(dc->EndDraw());
}
}
