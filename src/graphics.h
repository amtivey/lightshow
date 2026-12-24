#pragma once
#include <windows.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <d2d1.h>
#include <wrl/client.h>
#include <functional>
#include "show.h"

namespace luma {
using Microsoft::WRL::ComPtr;
inline void checkHR(HRESULT hr) { if (FAILED(hr)) throw hr; }
void drawCreditDancer(ID2D1RenderTarget* target, ID2D1Brush* brush, int dancer,
                      double beat, float x, float y, float height);

class Graphics {
    using VS = ComPtr<ID3D11VertexShader>;
    using PS = ComPtr<ID3D11PixelShader>;
    struct Surface {
        ComPtr<ID3D11Texture2D> texture;
        ComPtr<ID3D11RenderTargetView> rtv;
        ComPtr<ID3D11ShaderResourceView> srv;
        UINT w = 0, h = 0;
    };
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> ctx;
    ComPtr<IDXGISwapChain1> chain;
    ComPtr<ID2D1Factory> drawing;
    ComPtr<ID2D1RenderTarget> canvas;
    ComPtr<ID2D1RenderTarget> stencil;
    ComPtr<ID3D11ShaderResourceView> figure;
    ComPtr<ID2D1SolidColorBrush> ink;
    ComPtr<ID3D11Buffer> constants;
    ComPtr<ID3D11SamplerState> sampler;
    ComPtr<ID3D11BlendState> additive;
    ComPtr<ID3D11RasterizerState> raster;
    VS field, dust, quad;
    PS line, point, art, down, up, finish;
    Surface target, lights;
    std::array<Surface, 7> bloom;
    void create(Surface& surface, UINT w, UINT h, bool output = false);
    void bind(Surface& surface, bool add);
    void pass(Surface& dest, Surface& src, PS& shader, bool add, Surface* haze = nullptr);
public:
    explicit Graphics(HWND window);
    void resize(UINT width, UINT height);
    void render(const Show& show);
    ID2D1RenderTarget* overlay() const { return canvas.Get(); }
    void present(UINT interval) { checkHR(chain->Present(interval, 0)); }
    void save(const wchar_t* file);
    void readPixels(const std::function<void(BYTE*, UINT, UINT, UINT)>& consume);
};
}
