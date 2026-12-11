package com.Infinity.Nexus.Multiblock.client;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.Infinity.Nexus.Multiblock.api.MultiblockMotion;
import com.Infinity.Nexus.Multiblock.entity.MotionStructure.PartEntry;
import com.Infinity.Nexus.Multiblock.entity.MotionStructure.StructureSnapshot;
import com.Infinity.Nexus.Multiblock.entity.MultiblockMotionEntity;
import com.mojang.blaze3d.vertex.PoseStack;
import com.mojang.blaze3d.vertex.QuadInstance;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.renderer.SubmitNodeCollector;
import net.minecraft.client.renderer.block.BlockAndTintGetter;
import net.minecraft.client.renderer.block.BlockStateModelSet;
import net.minecraft.client.renderer.block.ModelBlockRenderer;
import net.minecraft.client.renderer.block.dispatch.BlockStateModel;
import net.minecraft.client.renderer.chunk.ChunkSectionLayer;
import net.minecraft.client.renderer.entity.EntityRenderer;
import net.minecraft.client.renderer.entity.EntityRendererProvider;
import net.minecraft.client.renderer.entity.state.EntityRenderState;
import net.minecraft.client.renderer.rendertype.RenderType;
import net.minecraft.client.renderer.rendertype.RenderTypes;
import net.minecraft.client.renderer.state.level.CameraRenderState;
import net.minecraft.client.renderer.texture.OverlayTexture;
import net.minecraft.client.resources.model.geometry.BakedQuad;
import net.minecraft.core.BlockPos;
import net.minecraft.util.LightCoordsUtil;
import net.minecraft.world.level.CardinalLighting;
import net.minecraft.world.level.ColorResolver;
import net.minecraft.world.level.LightLayer;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.RenderShape;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.lighting.LevelLightEngine;
import net.minecraft.world.level.material.FluidState;
import net.neoforged.neoforge.model.data.ModelData;
import org.joml.Quaternionf;
import org.joml.Vector3f;
import org.joml.Vector3fc;
import org.jspecify.annotations.Nullable;

/**
 * Desenha o snapshot esparso da parte movel e aplica a animacao (offset +
 * rotacao em torno do pivot) configurada no JSON.
 *
 * <p>Para manter o FPS alto em estruturas colossais, a geometria e' assada
 * (tesselada) uma unica vez por snapshot, com culling de faces internas entre
 * os proprios blocos, e depois desenhada em poucos draw calls (um por camada
 * de render) em vez de submeter cada bloco individualmente a cada frame.</p>
 */
public class MotionEntityRenderer extends EntityRenderer<MultiblockMotionEntity, MotionEntityRenderer.MotionRenderState> {

    public static class MotionRenderState extends EntityRenderState {
        public int sx;
        public int sy;
        public int sz;
        public float offsetX;
        public float offsetY;
        public float offsetZ;
        public float rotationX;
        public float rotationY;
        public float rotationZ;
        public float pivotX;
        public float pivotY;
        public float pivotZ;

        private @Nullable MotionGeometry geometry;
    }

    /** Um quad ja assado em espaco local da estrutura (relativo ao centro). */
    private record BakedEntry(BakedQuad quad, int color, int light) {
    }

    /** Geometria assada agrupada por camada de render. */
    private record MotionGeometry(List<BakedEntry> solid, List<BakedEntry> cutout, List<BakedEntry> translucent) {
        static final MotionGeometry EMPTY = new MotionGeometry(List.of(), List.of(), List.of());
    }

    /** Cache compartilhado pelo renderer (uma instancia por tipo de entidade). */
    private record CachedGeometry(StructureSnapshot snapshot, BlockStateModelSet modelSet, MotionGeometry geometry) {
    }

    private static final int MAX_CACHED_ENTITIES = 16;

    private final Map<UUID, CachedGeometry> geometryCache = new LinkedHashMap<>(16, 0.75F, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<UUID, CachedGeometry> eldest) {
            return this.size() > MAX_CACHED_ENTITIES;
        }
    };

    public MotionEntityRenderer(EntityRendererProvider.Context context) {
        super(context);
        this.shadowRadius = 1.5F;
    }

    @Override
    public MotionRenderState createRenderState() {
        return new MotionRenderState();
    }

    @Override
    public void extractRenderState(MultiblockMotionEntity entity, MotionRenderState state, float partialTick) {
        super.extractRenderState(entity, state, partialTick);
        StructureSnapshot snapshot = entity.structure();
        state.entityType = entity.getType();
        state.sx = snapshot.sx();
        state.sy = snapshot.sy();
        state.sz = snapshot.sz();
        if (snapshot.isEmpty()) {
            state.geometry = MotionGeometry.EMPTY;
            return;
        }

        MultiblockMotion.Transform transform = entity.motion().sample(
                entity.renderTicks(partialTick), snapshot.sx(), snapshot.sy(), snapshot.sz());
        state.offsetX = (float) transform.offset().x();
        state.offsetY = (float) transform.offset().y();
        state.offsetZ = (float) transform.offset().z();
        state.rotationX = (float) transform.rotation().x();
        state.rotationY = (float) transform.rotation().y();
        state.rotationZ = (float) transform.rotation().z();
        state.pivotX = (float) (transform.pivot().x() - snapshot.sx() / 2.0D);
        state.pivotY = (float) transform.pivot().y();
        state.pivotZ = (float) (transform.pivot().z() - snapshot.sz() / 2.0D);

        if (!(entity.level() instanceof ClientLevel)) {
            return;
        }
        BlockStateModelSet modelSet = Minecraft.getInstance().getModelManager().getBlockStateModelSet();
        UUID id = entity.getUUID();
        CachedGeometry cached = this.geometryCache.get(id);
        if (cached == null || cached.snapshot() != snapshot || cached.modelSet() != modelSet) {
            cached = new CachedGeometry(snapshot, modelSet, bake(snapshot, modelSet));
            this.geometryCache.put(id, cached);
        }
        state.geometry = cached.geometry();
    }

    private static MotionGeometry bake(StructureSnapshot snapshot, BlockStateModelSet modelSet) {
        List<BakedEntry> solid = new ArrayList<>();
        List<BakedEntry> cutout = new ArrayList<>();
        List<BakedEntry> translucent = new ArrayList<>();
        StructureGetter getter = new StructureGetter(snapshot);
        ModelBlockRenderer renderer = new ModelBlockRenderer(false, true, Minecraft.getInstance().getBlockColors());
        float halfX = snapshot.sx() / 2.0F;
        float halfZ = snapshot.sz() / 2.0F;

        for (PartEntry part : snapshot.parts()) {
            BlockState blockState = part.state();
            if (blockState.isAir() || blockState.getRenderShape() != RenderShape.MODEL) {
                continue;
            }
            BlockPos pos = new BlockPos(part.dx(), part.dy(), part.dz());
            BlockStateModel model = modelSet.get(blockState);
            float tx = part.dx() - halfX;
            float ty = part.dy();
            float tz = part.dz() - halfZ;
            renderer.tesselateBlock((x, y, z, quad, instance) -> {
                BakedEntry entry = new BakedEntry(
                        translate(quad, x, y, z), instance.getColor(0), LightCoordsUtil.FULL_BRIGHT);
                switch (quad.materialInfo().layer()) {
                    case SOLID -> solid.add(entry);
                    case CUTOUT -> cutout.add(entry);
                    case TRANSLUCENT -> translucent.add(entry);
                }
            }, tx, ty, tz, getter, pos, blockState, model, blockState.getSeed(pos));
        }
        if (solid.isEmpty() && cutout.isEmpty() && translucent.isEmpty()) {
            return MotionGeometry.EMPTY;
        }
        return new MotionGeometry(solid, cutout, translucent);
    }

    private static BakedQuad translate(BakedQuad quad, float dx, float dy, float dz) {
        return new BakedQuad(
                translate(quad.position0(), dx, dy, dz),
                translate(quad.position1(), dx, dy, dz),
                translate(quad.position2(), dx, dy, dz),
                translate(quad.position3(), dx, dy, dz),
                quad.packedUV0(),
                quad.packedUV1(),
                quad.packedUV2(),
                quad.packedUV3(),
                quad.direction(),
                quad.materialInfo(),
                quad.bakedNormals(),
                quad.bakedColors());
    }

    private static Vector3f translate(Vector3fc position, float dx, float dy, float dz) {
        return new Vector3f(position.x() + dx, position.y() + dy, position.z() + dz);
    }

    @Override
    public void submit(MotionRenderState state, PoseStack poseStack,
            SubmitNodeCollector collector, CameraRenderState camera) {
        MotionGeometry geometry = state.geometry;
        if (geometry == null || geometry == MotionGeometry.EMPTY) {
            super.submit(state, poseStack, collector, camera);
            return;
        }
        poseStack.pushPose();
        poseStack.translate(state.offsetX, state.offsetY, state.offsetZ);
        poseStack.translate(state.pivotX, state.pivotY, state.pivotZ);
        poseStack.mulPose(new Quaternionf()
                .rotateX((float) Math.toRadians(state.rotationX))
                .rotateY((float) Math.toRadians(state.rotationY))
                .rotateZ((float) Math.toRadians(state.rotationZ)));
        poseStack.translate(-state.pivotX, -state.pivotY, -state.pivotZ);
        submitLayer(collector, poseStack, geometry.solid(), RenderTypes.solidMovingBlock());
        submitLayer(collector, poseStack, geometry.cutout(), RenderTypes.cutoutMovingBlock());
        submitLayer(collector, poseStack, geometry.translucent(), RenderTypes.translucentMovingBlock());
        poseStack.popPose();
        super.submit(state, poseStack, collector, camera);
    }

    private static void submitLayer(SubmitNodeCollector collector, PoseStack poseStack,
            List<BakedEntry> entries, RenderType renderType) {
        if (entries.isEmpty()) {
            return;
        }
        collector.submitCustomGeometry(poseStack, renderType, (pose, buffer) -> {
            QuadInstance instance = new QuadInstance();
            instance.setOverlayCoords(OverlayTexture.NO_OVERLAY);
            for (BakedEntry entry : entries) {
                instance.setColor(entry.color());
                instance.setLightCoords(entry.light());
                buffer.putBakedQuad(pose, entry.quad(), instance);
            }
        });
    }

    @Override
    protected net.minecraft.world.phys.AABB getBoundingBoxForCulling(MultiblockMotionEntity entity) {
        return entity.getBoundingBox().inflate(8.0);
    }

    /**
     * Visao restrita do snapshot usada apenas durante a tessellacao para que o
     * {@link ModelBlockRenderer} possa descartar faces internas entre os proprios
     * blocos da estrutura movel.
     */
    private static final class StructureGetter implements BlockAndTintGetter {
        private final Map<Long, BlockState> states = new HashMap<>();
        private final int height;

        StructureGetter(StructureSnapshot snapshot) {
            for (PartEntry part : snapshot.parts()) {
                this.states.put(BlockPos.asLong(part.dx(), part.dy(), part.dz()), part.state());
            }
            this.height = snapshot.sy();
        }

        @Override
        public CardinalLighting cardinalLighting() {
            return CardinalLighting.DEFAULT;
        }

        @Override
        public LevelLightEngine getLightEngine() {
            return LevelLightEngine.EMPTY;
        }

        @Override
        public int getBrightness(LightLayer layer, BlockPos pos) {
            return 15;
        }

        @Override
        public int getRawBrightness(BlockPos pos, int darkening) {
            return 15;
        }

        @Override
        public int getBlockTint(BlockPos pos, ColorResolver color) {
            return -1;
        }

        @Override
        public @Nullable BlockEntity getBlockEntity(BlockPos pos) {
            return null;
        }

        @Override
        public BlockState getBlockState(BlockPos pos) {
            return this.states.getOrDefault(
                    BlockPos.asLong(pos.getX(), pos.getY(), pos.getZ()),
                    Blocks.AIR.defaultBlockState());
        }

        @Override
        public FluidState getFluidState(BlockPos pos) {
            return this.getBlockState(pos).getFluidState();
        }

        @Override
        public int getHeight() {
            return this.height;
        }

        @Override
        public int getMinY() {
            return 0;
        }

        @Override
        public ModelData getModelData(BlockPos pos) {
            return ModelData.EMPTY;
        }
    }
}
