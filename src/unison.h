// Included in graphics.cpp after the source contour tables. Keep in sync with web/unison.js.
using Joint = D2D1_POINT_2F;
using Outline = std::vector<Joint>;

// Resample both outside contours by perimeter distance and align their seams.
void morphPose(ID2D1Factory* factory, ID2D1RenderTarget* target, ID2D1Brush* brush,
               Clip from, Clip to, double beat, float t) {
    constexpr int count=128;
    double phase=beat/16-std::floor(beat/16);
    auto outline=[&](Clip clip) {
        const char* path=clip[size_t(phase*clip.size())%clip.size()];
        Outline vertices;
        while (*path) {
            Outline part;
            while (*path && *path!='.') {
                part.push_back({coordinate(path),coordinate(path+2)});
                path+=6;
            }
            if (*path) ++path;
            if (part.size()>vertices.size()) vertices.swap(part);
        }
        vertices.push_back(vertices.front());
        std::vector<float> distance{0};
        for (size_t i=1;i<vertices.size();++i)
            distance.push_back(distance.back()+std::hypot(vertices[i].x-vertices[i-1].x,vertices[i].y-vertices[i-1].y));
        std::array<Joint,count> result{};
        size_t j=1;
        for (int i=0;i<count;++i) {
            float d=distance.back()*i/count;
            while (j+1<distance.size() && distance[j]<d) ++j;
            float f=(d-distance[j-1])/std::max(.001f,distance[j]-distance[j-1]);
            Joint p=vertices[j-1], q=vertices[j];
            result[i]={p.x+(q.x-p.x)*f,p.y+(q.y-p.y)*f};
        }
        return result;
    };
    auto a=outline(from), b=outline(to);
    float best=1.e30f;
    int shift=0;
    for (int s=0;s<count;++s) {
        float error=0;
        for (int i=0;i<count;i+=4) {
            Joint q=b[(i+s)%count];
            float dx=q.x-a[i].x, dy=q.y-a[i].y;
            error+=dx*dx+dy*dy;
        }
        if (error<best) {best=error;shift=s;}
    }
    ComPtr<ID2D1PathGeometry> shape;
    ComPtr<ID2D1GeometrySink> sink;
    checkHR(factory->CreatePathGeometry(&shape));
    checkHR(shape->Open(&sink));
    for (int i=0;i<count;++i) {
        Joint p=a[i],q=b[(i+shift)%count];
        Joint v{p.x+(q.x-p.x)*t,p.y+(q.y-p.y)*t};
        if (i==0) sink->BeginFigure(v,D2D1_FIGURE_BEGIN_FILLED);
        else sink->AddLine(v);
    }
    sink->EndFigure(D2D1_FIGURE_END_CLOSED);
    checkHR(sink->Close());
    target->FillGeometry(shape.Get(),brush);
}
