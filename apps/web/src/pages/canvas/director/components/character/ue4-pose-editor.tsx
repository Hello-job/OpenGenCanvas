import { TransformControls } from '@react-three/drei'
import { createPortal, useFrame, useThree, type Size, type ThreeEvent } from '@react-three/fiber'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type RefObject,
} from 'react'
import { Object3D, Quaternion, Vector3, type Camera, type Bone, type Group } from 'three'

import type { DirectorCharacterBodyType } from '@/types/director'
import type { Ue4RestPose } from '@/pages/canvas/director/utils/ue4-mannequin-pose'
import {
  getUe4PoseGizmoSize,
  getUe4PoseControlPatch,
  getUe4PoseMarkerWorldRadius,
  UE4_POSE_JOINT_IDS,
  UE4_POSE_JOINTS,
  type Ue4PoseJointId,
} from '@/pages/canvas/director/utils/ue4-pose-joints'

type ResolvedPoseJoint = {
  bone: Bone
  id: Ue4PoseJointId
  markerBone: Bone
}

type Ue4PoseEditorProps = {
  bodyType: DirectorCharacterBodyType
  onCommit: (patch: Record<string, number>) => void
  restPose: Ue4RestPose
  scene: Group
}

const MARKER_COLOR = '#67e8f9'
const SELECTED_MARKER_COLOR = '#ffffff'
const HEAD_BONE_NAME = 'Bip001_Head_055'
const FOOT_BONE_NAME = 'Bip001_L_Foot_059'

function isBone(object: Object3D | undefined): object is Bone {
  return Boolean(object && 'isBone' in object && object.isBone === true)
}

function updateMarkerTransform(marker: Group, bone: Bone, radius: number, position: Vector3) {
  bone.getWorldPosition(position)
  marker.position.copy(position)
  marker.scale.setScalar(radius)
}

function getProjectedDistance(
  firstWorldPosition: Vector3,
  secondWorldPosition: Vector3,
  camera: Camera,
  size: Size,
  firstPosition: Vector3,
  secondPosition: Vector3,
) {
  firstPosition.copy(firstWorldPosition).project(camera)
  secondPosition.copy(secondWorldPosition).project(camera)
  return Math.hypot(
    ((firstPosition.x - secondPosition.x) * size.width) / 2,
    ((firstPosition.y - secondPosition.y) * size.height) / 2,
  )
}

function Ue4PoseJointMarker({
  joint,
  markerRadius,
  onSelect,
  selected,
}: {
  joint: ResolvedPoseJoint
  markerRadius: RefObject<number>
  onSelect: (jointId: Ue4PoseJointId) => void
  selected: boolean
}) {
  const markerRef = useRef<Group>(null!)
  const position = useMemo(() => new Vector3(), [])
  const [hovered, setHovered] = useState(false)

  useEffect(
    () => () => {
      document.body.style.cursor = ''
    },
    [],
  )

  useFrame(() => {
    const marker = markerRef.current
    if (!marker) return
    let currentRadius = markerRadius.current
    if (selected) currentRadius *= 1.18
    else if (hovered) currentRadius *= 1.1
    updateMarkerTransform(marker, joint.markerBone, currentRadius, position)
  })

  const selectJoint = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation()
    onSelect(joint.id)
  }

  return (
    <group
      ref={markerRef}
      name={`pose-joint-${joint.id}`}
      onPointerDown={selectJoint}
      onPointerOut={(event) => {
        event.stopPropagation()
        document.body.style.cursor = ''
        setHovered(false)
      }}
      onPointerOver={(event) => {
        event.stopPropagation()
        document.body.style.cursor = 'pointer'
        setHovered(true)
      }}
    >
      <mesh renderOrder={31}>
        <sphereGeometry args={[1, 20, 16]} />
        <meshBasicMaterial
          color={selected ? SELECTED_MARKER_COLOR : MARKER_COLOR}
          depthTest={false}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh renderOrder={29} scale={2.4}>
        <sphereGeometry args={[1, 12, 10]} />
        <meshBasicMaterial depthTest={false} depthWrite={false} opacity={0} transparent />
      </mesh>
    </group>
  )
}

function Ue4PoseRotationControl({
  bodyType,
  gizmoSize,
  joint,
  onCommit,
  restPose,
}: {
  bodyType: DirectorCharacterBodyType
  gizmoSize: RefObject<number>
  joint: ResolvedPoseJoint
  onCommit: (patch: Record<string, number>) => void
  restPose: Ue4RestPose
}) {
  const proxy = useMemo(() => new Object3D(), [])
  const dragging = useRef(false)
  const proxyStart = useRef(new Quaternion())
  const boneStart = useRef(new Quaternion())
  const delta = useRef(new Quaternion())
  const controlsRef = useRef<ComponentRef<typeof TransformControls>>(null)
  const definition = UE4_POSE_JOINTS[joint.id]

  const syncProxyToBone = useCallback(() => {
    joint.bone.getWorldPosition(proxy.position)
    joint.bone.getWorldQuaternion(proxy.quaternion)
    proxy.scale.set(1, 1, 1)
    proxy.updateMatrixWorld(true)
  }, [joint.bone, proxy])

  useFrame(() => {
    controlsRef.current?.setSize(gizmoSize.current)
    if (!dragging.current) syncProxyToBone()
  })

  const previewRotation = () => {
    if (!dragging.current) return
    delta.current.copy(proxyStart.current).invert().multiply(proxy.quaternion)
    joint.bone.quaternion.copy(boneStart.current).multiply(delta.current).normalize()
    joint.bone.updateWorldMatrix(true, true)
  }

  const beginRotation = () => {
    syncProxyToBone()
    proxyStart.current.copy(proxy.quaternion)
    boneStart.current.copy(joint.bone.quaternion)
    dragging.current = true
  }

  const finishRotation = () => {
    previewRotation()
    dragging.current = false
    const rest = restPose[definition.boneName]
    if (!rest) return
    onCommit(
      getUe4PoseControlPatch(
        joint.id,
        joint.bone.quaternion,
        new Quaternion().fromArray(rest.quaternion),
        bodyType,
      ),
    )
  }

  return (
    <>
      <primitive object={proxy} />
      <TransformControls
        ref={controlsRef}
        mode="rotate"
        object={proxy}
        onMouseDown={beginRotation}
        onMouseUp={finishRotation}
        onObjectChange={previewRotation}
        rotationSnap={Math.PI / 180}
        showX={'x' in definition.axes}
        showY={'y' in definition.axes}
        showZ={'z' in definition.axes}
        size={gizmoSize.current}
        space="local"
      />
    </>
  )
}

export function Ue4PoseEditor({ bodyType, onCommit, restPose, scene }: Ue4PoseEditorProps) {
  const threeScene = useThree((state) => state.scene)
  const [selectedJointId, setSelectedJointId] = useState<Ue4PoseJointId | null>(null)
  const markerRadius = useRef(0.04)
  const gizmoSize = useRef(0.5)
  const headWorldPosition = useMemo(() => new Vector3(), [])
  const footWorldPosition = useMemo(() => new Vector3(), [])
  const projectedHeadPosition = useMemo(() => new Vector3(), [])
  const projectedFootPosition = useMemo(() => new Vector3(), [])
  const joints = useMemo(
    () =>
      UE4_POSE_JOINT_IDS.flatMap((id) => {
        const definition = UE4_POSE_JOINTS[id]
        const bone = scene.getObjectByName(definition.boneName)
        const markerBoneName =
          'markerBoneName' in definition ? definition.markerBoneName : definition.boneName
        const markerBone = scene.getObjectByName(markerBoneName)
        return isBone(bone) && isBone(markerBone) ? [{ bone, id, markerBone }] : []
      }),
    [scene],
  )
  const measurementBones = useMemo(() => {
    const head = scene.getObjectByName(HEAD_BONE_NAME)
    const foot = scene.getObjectByName(FOOT_BONE_NAME)
    return isBone(head) && isBone(foot) ? { foot, head } : null
  }, [scene])
  const selectedJoint = joints.find((joint) => joint.id === selectedJointId)

  useFrame(({ camera, size }) => {
    if (!measurementBones) return
    measurementBones.head.getWorldPosition(headWorldPosition)
    measurementBones.foot.getWorldPosition(footWorldPosition)
    markerRadius.current = getUe4PoseMarkerWorldRadius(
      headWorldPosition.distanceTo(footWorldPosition),
    )
    const projectedHeight = getProjectedDistance(
      headWorldPosition,
      footWorldPosition,
      camera,
      size,
      projectedHeadPosition,
      projectedFootPosition,
    )
    gizmoSize.current = getUe4PoseGizmoSize(projectedHeight)
  })

  return createPortal(
    <>
      {joints.map((joint) => (
        <Ue4PoseJointMarker
          key={joint.id}
          joint={joint}
          markerRadius={markerRadius}
          onSelect={setSelectedJointId}
          selected={joint.id === selectedJointId}
        />
      ))}
      {selectedJoint ? (
        <Ue4PoseRotationControl
          key={selectedJoint.id}
          bodyType={bodyType}
          gizmoSize={gizmoSize}
          joint={selectedJoint}
          onCommit={onCommit}
          restPose={restPose}
        />
      ) : null}
    </>,
    threeScene,
  )
}
