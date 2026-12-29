#pragma once
#include "graphics.h"
#include <dwrite.h>
#include <string_view>

namespace luma {
enum class Action {
    none, surface, pause, previous, next, scene, palette, adjust, fullscreen,
    device, minimize, maximize, close, selectScene, selectPalette, selectDevice,
    cycle, slider, reset, scroll, dancers, mirror, cadence, about, footage, accept, picks, pick
};
struct Hit {
    Action action = Action::none;
    int index = 0;
    D2D1_RECT_F bounds{};
};

// Action::pick numbers the controls of the picks panel in Tab order:
// for each group All on, All off and then its switches.
enum { allOn = -2, allOff = -1 };
struct PickControl { int group, item; };
constexpr PickControl pickControl(int index) {
    int group = 0;
    for (; index >= int(pickGroups[group].names.size())+2; ++group) index -= int(pickGroups[group].names.size())+2;
    return {group,index-2};
}
inline constexpr int pickControls = [] {
    int n = 0;
    for (auto& group : pickGroups) n += int(group.names.size())+2;
    return n;
}();

class Controls {
    ComPtr<IDWriteFactory> factory;
    ComPtr<IDWriteTextFormat> fonts[4];
    ComPtr<ID2D1SolidColorBrush> brush;
    ID2D1RenderTarget* dc = nullptr;
    std::vector<Hit> hits;
    float opacity = 1;
    float width = 0, height = 0;
    ID2D1SolidColorBrush* ink(UINT32 rgb, float alpha = 1);
    void stroke(float x, float y, float x2, float y2, UINT32 rgb, float size = 1.7f, float alpha = 1);
    void dot(float x, float y, float r, UINT32 rgb, float alpha = 1);
    void box(float x, float y, float w, float h, float radius, UINT32 rgb, float alpha = 1);
    void label(std::wstring_view str, float x, float y, float w, int font = 0, UINT32 rgb = 0xf6f6ff,
               DWRITE_TEXT_ALIGNMENT align = DWRITE_TEXT_ALIGNMENT_LEADING);
    void panel(float x, float y, float w, float h, float r);
    void warningText(float x, float y);
    void arrow(float x, float y, int direction);
    void checkmark(float x, float y);
    void sceneIcon(float x, float y, int scene);
    void swatch(float x, float y, int palette);
    bool button(Action action, float x, float y, float w, float h, int index = 0, bool on = false);
    void heading(const Show& show, const AudioState& state, bool full, bool maximized);
    void windowButtons(bool full, bool maximized);
    void toolbar(const Show& show, bool full);
    void warningPanel();
    void devices(const AudioState& audio);
    void settings(const Show& show, float x, float bottom);
    void toggle(float x, float y, bool on);
    void picksPanel(const Show& show, float x, float bottom);
public:
    float scale = 1, mx = -1, my = -1;
    float idle = 0;
    Action menu = Action::none;
    bool warning = false;
    std::vector<Output> outputs;
    Output pinned;
    int offset = 0, page = 0;
    int focus = -1; // The highlighted control in the picks panel.
    Controls();
    Hit at(float x, float y) const;
    void draw(ID2D1RenderTarget* target, const Show& show, const AudioState& audio,
              bool fullscreen, bool maximized, float alpha);
};
}
