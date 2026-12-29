#include "controls.h"
#include <windowsx.h>
#include <shellapi.h>
#include <dwmapi.h>
#include <memory>

namespace luma {
using enum Action;
using Clock = std::chrono::steady_clock;

// Saved per user. If this fails, the warning appears again on the next start.
constexpr wchar_t settingsKey[] = L"Software\\Luma", acceptedValue[] = L"WarningAccepted";
bool warningAccepted() {
    DWORD value = 0, size = sizeof(value);
    return RegGetValueW(HKEY_CURRENT_USER,settingsKey,acceptedValue,RRF_RT_REG_DWORD,nullptr,&value,&size) == ERROR_SUCCESS && value;
}
void saveWarningAccepted() {
    DWORD value = 1;
    RegSetKeyValueW(HKEY_CURRENT_USER,settingsKey,acceptedValue,REG_DWORD,&value,sizeof(value));
}
// What shuffle and Auto may not pick, by name. A value that is missing or damaged means that everything is on.
constexpr const wchar_t* offValues[]{L"ScenesOff",L"DanceOff",L"MirrorsOff"};
unsigned loadPicks(int group) {
    wchar_t list[1024]{};
    DWORD size = sizeof(list);
    if (RegGetValueW(HKEY_CURRENT_USER,settingsKey,offValues[group],RRF_RT_REG_MULTI_SZ,nullptr,list,&size) != ERROR_SUCCESS)
        return everyPick(group);
    return picksWithout(group,list);
}
void savePicks(int group, unsigned on) {
    auto list = namesOff(group,on);
    if (list.empty()) RegDeleteKeyValueW(HKEY_CURRENT_USER,settingsKey,offValues[group]);
    else RegSetKeyValueW(HKEY_CURRENT_USER,settingsKey,offValues[group],REG_MULTI_SZ,
                         list.c_str(),DWORD((list.size()+1)*sizeof(wchar_t)));
}

class App {
    HWND window{};
    std::unique_ptr<Graphics> graphics;
    Audio audio;
    Controls ui;
    Show show;
    Hit drag{};
    Action pressed = none;
    Clock::time_point last = Clock::now();
    WINDOWPLACEMENT original{sizeof(WINDOWPLACEMENT)};
    bool full = false, hidden = false;
    float alpha = 1, silence = 5;
    UINT interval = 1;

    void fullscreenMode() {
        MONITORINFO m{sizeof(m)};
        GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST),&m);
        if (!full) {
            GetWindowPlacement(window, &original);
            full = true;
            SetWindowLongPtrW(window, GWL_STYLE, WS_POPUP | WS_VISIBLE);
            auto r = m.rcMonitor;
            SetWindowPos(window,HWND_TOP,r.left,r.top,r.right-r.left,r.bottom-r.top,SWP_FRAMECHANGED);
        } else {
            full = false;
            SetWindowLongPtrW(window,GWL_STYLE,WS_OVERLAPPEDWINDOW | WS_VISIBLE);
            SetWindowPlacement(window,&original);
            SetWindowPos(window,nullptr,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOZORDER|SWP_FRAMECHANGED);
        }
    }
    void refreshInterval() {
        MONITORINFOEXW m{};
        m.cbSize = sizeof(m);
        GetMonitorInfoW(MonitorFromWindow(window,MONITOR_DEFAULTTONEAREST), &m);
        DEVMODEW mode{};
        mode.dmSize = sizeof(mode);
        if (EnumDisplaySettingsW(m.szDevice, ENUM_CURRENT_SETTINGS, &mode))
            interval = std::clamp((mode.dmDisplayFrequency + 30u) / 75u, 1ul, 4ul);
    }
    void frame() {
        RECT r{};
        GetClientRect(window,&r);
        if (r.right <= 0 || r.bottom <= 0) return;
        if (!graphics) graphics = std::make_unique<Graphics>(window);
        graphics->resize(r.right,r.bottom);
        auto now = Clock::now();
        float dt = std::min(.08f,std::chrono::duration<float>(now-last).count());
        last = now;
        auto state = audio.read();
        if (!ui.warning) {
            show.advance(state.signal,dt);
            silence = state.signal.energy > .01f ? 0.f : silence + dt;
        }
        ui.scale = std::min({GetDpiForWindow(window)/96.f,r.right/510.f,r.bottom/616.f});
        ui.idle += dt;
        bool passive = ui.idle > 3 && !ui.warning && !show.paused && ui.menu == none && drag.action == none;
        bool vanish = hidden || (passive && (full || (state.status == Status::listening && silence < 2)));
        float before = alpha;
        alpha = std::clamp(alpha + (vanish ? -3.f : 8.f)*dt, 0.f, 1.f);
        if (before != alpha && (alpha == 0 || before == 0)) cursor();
        if (!ui.warning) graphics->render(show);
        ui.draw(graphics->overlay(),show,state,full,IsZoomed(window) != FALSE,alpha);
        graphics->present(interval);
    }
    void cursor() {
        POINT pt;
        if (!GetCursorPos(&pt) || WindowFromPoint(pt) != window) return;
        ScreenToClient(window,&pt);
        auto hit = ui.at(pt.x/ui.scale,pt.y/ui.scale);
        bool hand = hit.action != none && hit.action != surface;
        SetCursor(alpha == 0 && full ? nullptr : LoadCursorW(nullptr, hand ? IDC_HAND : IDC_ARROW));
    }
    void sliderMove() {
        if (drag.action != slider) return;
        auto r = drag.bounds;
        float v = std::clamp((ui.mx-r.left)/(r.right-r.left),0.f,1.f)*(drag.index==4 ? 1 : 2);
        float* fields[]{&show.sensitivity,&show.motion,&show.glow,&show.psychedelia,&show.dancerShare};
        *fields[drag.index] = roundf(v * 100) / 100;
        if (drag.index==4 && !show.dancers && show.dancerShare>0) activate(dancers,1);
    }
    void setPicks(int group, unsigned on) {
        show.setPicks(group,on);
        savePicks(group,on);
    }
    void activate(Action action, int index = 0) {
        auto prior = ui.menu;
        ui.menu = none;
        ui.idle = 0;
        hidden = false;
        switch (action) {
            case pause: show.paused = !show.paused; break;
            case previous: show.change(show.scene-1); break;
            case next: show.change(show.scene+1); break;
            case selectScene: show.change(index); break;
            case selectPalette: show.setPalette(index); break;
            case selectDevice:
                ui.pinned = index < 0 ? Output{} : ui.outputs.at(index);
                audio.select(ui.pinned.id);
                show.dynamics = {};
                show.rhythm = {};
                show.director = {};
                show.mood = {};
                show.clock.restart();
                break;
            case footage: {
                constexpr const wchar_t* videos[]{
                    L"https://www.pexels.com/video/silhouette-of-a-woman-dancing-8111663/",
                    L"https://www.pexels.com/video/a-woman-in-red-standing-in-front-of-a-red-light-19192489/",
                    L"https://www.pexels.com/video/a-woman-dancing-in-pink-background-7669041/"};
                ShellExecuteW(window,L"open",videos[index],nullptr,nullptr,SW_SHOWNORMAL);
                break;
            }
            case about: case device: case adjust: case palette: case scene: case picks:
                if (action == device && prior != action) {
                    ui.outputs = Audio::devices();
                    ui.outputs.insert(ui.outputs.begin(),allOutputs);
                    ui.offset = 0;
                }
                ui.focus = -1;
                if (prior != action) ui.menu = action;
                break;
            case pick: {
                auto [group,item] = pickControl(index);
                setPicks(group,item == allOn ? everyPick(group) : item == allOff ? 0 : show.picks[group]^(1u<<item));
                ui.menu = prior;
                break;
            }
            case cycle:
                show.clock.restart();
                show.cycle = !show.cycle;
                ui.menu = adjust;
                break;
            case cadence:
                show.clock.interval = index;
                show.clock.restart();
                show.cycle = true;
                ui.menu = adjust;
                break;
            case reset:
                show.sensitivity = show.motion = show.glow = show.psychedelia = 1;
                show.dancers = 6;
                show.dancerShare = .5f;
                show.director = {};
                show.cast={};
                show.mirror = Mirrors{};
                show.setPalette(followMusic);
                show.clock = {};
                show.cycle = true;
                for (int group = 0; group < int(std::size(pickGroups)); ++group) setPicks(group,everyPick(group));
                ui.menu = adjust;
                break;
            case dancers: {
                constexpr int order[]{0,6,1,2,3,4,5};
                auto current=std::find(std::begin(order),std::end(order),show.dancers)-std::begin(order);
                show.dancers = index ? order[(current + 7 + index) % 7] : 0;
                if (show.dancers==6) show.director={};
                show.cast.enter(show.danceMode(),show.rng);
                ui.menu = prior;
                break;
            }
            case mirror:
                if (show.psychedelia == 0) show.psychedelia = 1;
                show.mirror.select(index ? show.mirror.mode + index : 0, show.paused, show.picks[mirrorPicks]);
                ui.menu = prior;
                break;
            case accept: ui.warning = false; saveWarningAccepted(); break;
            case fullscreen: fullscreenMode(); break;
            case minimize: ShowWindow(window,SW_MINIMIZE); break;
            case maximize: ShowWindow(window,IsZoomed(window) ? SW_RESTORE : SW_MAXIMIZE); break;
            case close: PostMessageW(window,WM_CLOSE,0,0); break;
            case scroll: ui.offset += index; [[fallthrough]];
            case surface: case slider: ui.menu = prior; break;
            default: break;
        }
    }
    void key(WPARAM code) {
        if (ui.warning) {
            if (code == VK_RETURN) activate(accept);
            return;
        }
        const bool choosing = ui.menu == picks, focused = choosing && ui.focus >= 0;
        switch (code) {
            case VK_TAB: {
                if (!choosing) break;
                bool back = GetKeyState(VK_SHIFT) < 0;
                if (!focused) ui.focus = back ? pickControls-1 : 0;
                else ui.focus = (ui.focus+(back ? pickControls-1 : 1))%pickControls;
                break;
            }
            case VK_RETURN: if (focused && pickControl(ui.focus).item < 0) activate(pick,ui.focus); break;
            case VK_SPACE: focused ? activate(pick,ui.focus) : activate(pause); break;
            case 'F': case VK_F11: activate(fullscreen); break;
            case VK_LEFT: if (!choosing) activate(previous); break;
            case VK_RIGHT: if (!choosing) activate(next); break;
            case '1': case '2': case '3': case '4': activate(selectScene,int(code-'1')); break;
            case 'P': activate(selectPalette,(show.palette+1)%paletteCount); break;
            case 'V': activate(dancers,1); break;
            case 'I': activate(about); break;
            case 'M': activate(mirror); break;
            case 'K': show.psychedelia = show.psychedelia ? 0.f : 1.f; break;
            case 'S': activate(adjust); break;
            case 'T': activate(picks); break;
            case 'D': activate(device); break;
            case 'A': activate(cycle); ui.menu = none; break;
            case 'H': ui.menu = none; hidden = !hidden; ui.idle = 0; break;
            case VK_ESCAPE:
                if (ui.menu != none || hidden) activate(none);
                else if (full) activate(fullscreen);
                break;
        }
    }
    LRESULT hitTest(LPARAM lp) {
        POINT p{GET_X_LPARAM(lp),GET_Y_LPARAM(lp)};
        ScreenToClient(window,&p);
        RECT r{};
        GetClientRect(window,&r);
        int edge = int(6*ui.scale);
        if (!full && !IsZoomed(window)) {
            if (p.y < edge) return p.x < edge ? HTTOPLEFT : p.x >= r.right-edge ? HTTOPRIGHT : HTTOP;
            if (p.y >= r.bottom-edge) return p.x < edge ? HTBOTTOMLEFT : p.x >= r.right-edge ? HTBOTTOMRIGHT : HTBOTTOM;
            if (p.x < edge) return HTLEFT;
            if (p.x >= r.right-edge) return HTRIGHT;
        }
        if (!full && p.y < 57*ui.scale && ui.at(p.x/ui.scale,p.y/ui.scale).action == none && ui.menu == none)
            return HTCAPTION;
        return HTCLIENT;
    }

    void pointer(LPARAM lp) {
        ui.mx = GET_X_LPARAM(lp)/ui.scale;
        ui.my = GET_Y_LPARAM(lp)/ui.scale;
        ui.idle = 0;
        hidden = false;
    }
    LRESULT message(UINT msg, WPARAM wp, LPARAM lp) {
        switch (msg) {
            case WM_NCCALCSIZE: return 0;
            case WM_NCHITTEST: return hitTest(lp);
            case WM_GETMINMAXINFO: {
                auto limits = reinterpret_cast<MINMAXINFO*>(lp);
                MONITORINFO m{sizeof(m)};
                GetMonitorInfoW(MonitorFromWindow(window,MONITOR_DEFAULTTONEAREST),&m);
                RECT bounds = full ? m.rcMonitor : m.rcWork;
                limits->ptMaxPosition = {bounds.left-m.rcMonitor.left,bounds.top-m.rcMonitor.top};
                limits->ptMaxSize = {bounds.right-bounds.left,bounds.bottom-bounds.top};
                limits->ptMinTrackSize = {510,400};
                return 0;
            }
            case WM_DPICHANGED: {
                auto r = reinterpret_cast<RECT*>(lp);
                if (!full) SetWindowPos(window,nullptr,r->left,r->top,r->right-r->left,r->bottom-r->top,SWP_NOZORDER);
                return 0;
            }
            case WM_EXITSIZEMOVE: case WM_DISPLAYCHANGE: refreshInterval(); return 0;
            case WM_ERASEBKGND: return 1;
            case WM_PAINT: ValidateRect(window,nullptr); return 0;
            case WM_LBUTTONDOWN: {
                pointer(lp);
                auto hit = ui.at(ui.mx,ui.my);
                if (hit.action == slider) {
                    SetCapture(window);
                    drag = hit;
                    sliderMove();
                }
                pressed = hit.action;
                ui.focus = -1;
                activate(hit.action, hit.index);
                return 0;
            }
            case WM_LBUTTONDBLCLK: {
                pointer(lp);
                auto hit = ui.at(ui.mx,ui.my);
                ui.focus = -1;
                // A double-click on Continue must not also go full screen.
                if (hit.action == none && ui.menu == none && !ui.warning && pressed != accept) activate(fullscreen);
                else activate(hit.action,hit.index);
                return 0;
            }
            case WM_LBUTTONUP:
                if (drag.action == slider) {
                    pointer(lp);
                    sliderMove();
                    ReleaseCapture();
                }
                return 0;
            case WM_CAPTURECHANGED: drag = {}; return 0;
            case WM_MOUSEMOVE: {
                pointer(lp);
                sliderMove();
                TRACKMOUSEEVENT follow{sizeof(follow),TME_LEAVE,window};
                TrackMouseEvent(&follow);
                cursor();
                return 0;
            }
            case WM_NCMOUSEMOVE:
                ui.idle = 0;
                hidden = false;
                break;
            case WM_MOUSELEAVE: ui.mx = ui.my = -1; return 0;
            case WM_MOUSEWHEEL:
                if (ui.menu == device) ui.offset -= GET_WHEEL_DELTA_WPARAM(wp)/WHEEL_DELTA;
                return 0;
            case WM_SETCURSOR:
                if (LOWORD(lp) == HTCLIENT) { cursor(); return TRUE; }
                break;
            case WM_KEYDOWN: if (!(lp & (1LL<<30)) || wp == VK_TAB) key(wp); return 0;
            case WM_KILLFOCUS: ui.menu = none; return 0;
            case WM_DESTROY: PostQuitMessage(0); return 0;
        }
        return DefWindowProcW(window,msg,wp,lp);
    }
    static LRESULT CALLBACK procedure(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
        auto app = reinterpret_cast<App*>(GetWindowLongPtrW(hwnd,GWLP_USERDATA));
        if (msg == WM_NCCREATE) {
            app = static_cast<App*>(reinterpret_cast<CREATESTRUCTW*>(lp)->lpCreateParams);
            SetWindowLongPtrW(hwnd,GWLP_USERDATA,reinterpret_cast<LONG_PTR>(app));
            app->window = hwnd;
        }
        return app ? app->message(msg,wp,lp) : DefWindowProcW(hwnd,msg,wp,lp);
    }
public:
    int run(HINSTANCE instance) {
        WNDCLASSEXW wc{sizeof(wc)};
        wc.hInstance = instance;
        wc.lpfnWndProc = procedure;
        wc.lpszClassName = L"LumaVisualizer";
        wc.style = CS_DBLCLKS;
        wc.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(1));
        if (!RegisterClassExW(&wc)) throw HRESULT_FROM_WIN32(GetLastError());
        RECT work{};
        SystemParametersInfoW(SPI_GETWORKAREA,0,&work,0);
        int w = std::min(int(1280 * GetDpiForSystem()/96),int((work.right-work.left)*.9));
        int h = std::min(w*9/16,int((work.bottom-work.top)*.9));
        int x = (work.right+work.left-w)/2, y = (work.bottom+work.top-h)/2;
        if (!CreateWindowExW(0,wc.lpszClassName,L"Luma — Audio Visualizer",WS_OVERLAPPEDWINDOW,
                             x,y,w,h,nullptr,nullptr,instance,this)) throw HRESULT_FROM_WIN32(GetLastError());
        BOOL dark = TRUE;
        DwmSetWindowAttribute(window,DWMWA_USE_IMMERSIVE_DARK_MODE,&dark,sizeof(dark));
        refreshInterval();
        audio.select();
        for (int group = 0; group < int(std::size(pickGroups)); ++group) show.picks[group] = loadPicks(group);
        show.start();
        ui.warning = !warningAccepted();
        frame();
        ShowWindow(window,SW_SHOW);
        while (true) {
            MSG msg;
            while (PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)) {
                if (msg.message == WM_QUIT) return int(msg.wParam);
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            if (IsIconic(window)) {
                WaitMessage();
                continue;
            }
            try { frame(); }
            catch (HRESULT hr) {
                if (hr != DXGI_ERROR_DEVICE_RESET && hr != DXGI_ERROR_DEVICE_REMOVED && hr != D2DERR_RECREATE_TARGET)
                    throw;
                graphics.reset();
                frame();
            }
            if (show.paused && ui.idle > .6f)
                MsgWaitForMultipleObjects(0,nullptr,FALSE,50,QS_ALLINPUT);
        }
    }
};
}

int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,PWSTR,int) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    HRESULT init = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    int result = 1;
    try {
        luma::checkHR(init);
        result = luma::App().run(instance);
    } catch (HRESULT error) {
        wchar_t message[160];
        swprintf_s(message,L"Luma could not initialize the display (0x%08lX).",error);
        MessageBoxW(nullptr,message,L"Luma",MB_ICONERROR);
    }
    if (SUCCEEDED(init)) CoUninitialize();
    return result;
}
